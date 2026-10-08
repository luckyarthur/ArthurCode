import Foundation

/// Everything a policy can dial. Each implementation's whole job is to hand
/// back a stream that already speaks plain payload bytes, whatever framing it
/// had to do to get there.
protocol Outbound {
    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream
}

enum OutboundFactory {
    static func make(for policy: ResolvedPolicy) throws -> Outbound {
        switch policy {
        case .direct:
            return DirectOutbound()
        case .reject:
            return RejectOutbound()
        case .server(let server):
            switch server.proto {
            case .shadowsocks: return ShadowsocksOutbound(server: server)
            case .trojan: return TrojanOutbound(server: server)
            case .socks5: return Socks5Outbound(server: server)
            case .http: return HTTPOutbound(server: server)
            case .vmess, .vless:
                throw ProxyError.unsupported("\(server.proto.label) dialling is not implemented")
            }
        }
    }
}

// MARK: - Direct and reject

struct DirectOutbound: Outbound {
    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream {
        let stream = TCPStream(host: target.host, port: target.port, tls: nil,
                               connectTimeout: settings.connectTimeout)
        try await stream.open()
        return stream
    }
}

struct RejectOutbound: Outbound {
    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream {
        throw ProxyError.rejected
    }
}

// MARK: - Shared helper

extension ProxyServer {
    var tlsConfig: TLSConfig? {
        tls ? TLSConfig(serverName: tlsServerName, skipCertVerify: skipCertVerify) : nil
    }

    func dial(settings: GeneralSettings, forceTLS: Bool = false) async throws -> TCPStream {
        let config = forceTLS
            ? TLSConfig(serverName: tlsServerName, skipCertVerify: skipCertVerify)
            : tlsConfig
        let stream = TCPStream(host: host, port: port, tls: config,
                               connectTimeout: settings.connectTimeout)
        try await stream.open()
        return stream
    }
}

// MARK: - Trojan

/// Trojan hides in plain sight: a normal TLS connection whose first bytes are
/// the hex SHA-224 of the password. A server that doesn't recognise them is
/// expected to serve real web content instead, so a wrong password looks like
/// a website rather than a failure.
struct TrojanOutbound: Outbound {
    let server: ProxyServer

    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream {
        let stream = try await server.dial(settings: settings, forceTLS: true)

        var request = Data(SHA224.hexString(Data(server.password.utf8)).utf8)
        request.append(contentsOf: [0x0d, 0x0a])
        request.append(0x01) // CONNECT
        request.append(SocksAddress.encode(target))
        request.append(contentsOf: [0x0d, 0x0a])

        try await stream.write(request)
        return stream
    }
}

// MARK: - SOCKS5

struct Socks5Outbound: Outbound {
    let server: ProxyServer

    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream {
        let stream = try await server.dial(settings: settings)
        let reader = StreamReader(stream)

        let wantsAuth = !server.username.isEmpty
        try await stream.write(Data([0x05, 0x01, wantsAuth ? 0x02 : 0x00]))

        let greeting = try await reader.readExactly(2)
        guard greeting[greeting.startIndex] == 0x05 else {
            throw ProxyError.handshake("not a SOCKS5 server")
        }
        let method = greeting[greeting.index(after: greeting.startIndex)]

        switch method {
        case 0x00:
            break
        case 0x02:
            guard wantsAuth else { throw ProxyError.handshake("server demanded credentials") }
            var auth = Data([0x01])
            let user = Data(server.username.utf8), password = Data(server.password.utf8)
            auth.append(UInt8(user.count)); auth.append(user)
            auth.append(UInt8(password.count)); auth.append(password)
            try await stream.write(auth)
            let reply = try await reader.readExactly(2)
            guard reply[reply.index(after: reply.startIndex)] == 0x00 else {
                throw ProxyError.handshake("credentials rejected")
            }
        default:
            throw ProxyError.handshake("no acceptable authentication method")
        }

        var request = Data([0x05, 0x01, 0x00])
        request.append(SocksAddress.encode(target))
        try await stream.write(request)

        let head = try await reader.readExactly(4)
        let bytes = [UInt8](head)
        guard bytes[1] == 0x00 else { throw ProxyError.handshake("server replied \(bytes[1])") }

        // Consume the bound address so the payload starts clean.
        switch bytes[3] {
        case SocksAddress.typeIPv4: _ = try await reader.readExactly(4 + 2)
        case SocksAddress.typeIPv6: _ = try await reader.readExactly(16 + 2)
        case SocksAddress.typeDomain:
            let length = try await reader.readByte()
            _ = try await reader.readExactly(Int(length) + 2)
        default: throw ProxyError.handshake("unknown bound address type")
        }

        let leftover = await reader.takeBuffered()
        return leftover.isEmpty ? stream : PrefixedStream(base: stream, pending: leftover)
    }
}

// MARK: - HTTP CONNECT

struct HTTPOutbound: Outbound {
    let server: ProxyServer

    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream {
        let stream = try await server.dial(settings: settings)
        let reader = StreamReader(stream)

        var request = "CONNECT \(target.description) HTTP/1.1\r\nHost: \(target.description)\r\n"
        if !server.username.isEmpty {
            let credential = Data("\(server.username):\(server.password)".utf8).base64EncodedString()
            request += "Proxy-Authorization: Basic \(credential)\r\n"
        }
        request += "Proxy-Connection: Keep-Alive\r\n\r\n"
        try await stream.write(Data(request.utf8))

        let statusLine = try await reader.readLine()
        let fields = statusLine.split(separator: " ")
        guard fields.count >= 2, let code = Int(fields[1]), (200..<300).contains(code) else {
            throw ProxyError.handshake("proxy answered \(statusLine)")
        }
        while true {
            let line = try await reader.readLine()
            if line.isEmpty { break }
        }

        let leftover = await reader.takeBuffered()
        return leftover.isEmpty ? stream : PrefixedStream(base: stream, pending: leftover)
    }
}

/// Replays bytes that a handshake read ahead of itself before falling through
/// to the underlying stream.
actor PrefixedStream: ProxyStream {
    private let base: ProxyStream
    private var pending: Data?

    init(base: ProxyStream, pending: Data) {
        self.base = base
        self.pending = pending
    }

    func write(_ data: Data) async throws { try await base.write(data) }

    func read() async throws -> Data? {
        if let pending, !pending.isEmpty {
            self.pending = nil
            return pending
        }
        return try await base.read()
    }

    func close() async { await base.close() }
}
