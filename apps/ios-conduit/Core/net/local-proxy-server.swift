import Foundation
import Network

/// The inbound half: a SOCKS5 listener and an HTTP-proxy listener, both feeding
/// the same `ProxyEngine`.
///
/// This is what makes the engine usable — and testable — without the network
/// extension. The tunnel points its `NEProxySettings` here; on the simulator you
/// can equally point `curl -x` or a browser at it.
final class LocalProxyServer: @unchecked Sendable {
    enum Mode: String, Sendable {
        case socks5 = "SOCKS5"
        case http = "HTTP"
    }

    let mode: Mode
    let port: UInt16
    private let allowLAN: Bool
    private let engine: ProxyEngine
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.arthurcode.conduit.listener")

    init(mode: Mode, port: UInt16, allowLAN: Bool, engine: ProxyEngine) {
        self.mode = mode
        self.port = port
        self.allowLAN = allowLAN
        self.engine = engine
    }

    func start() throws {
        guard let localPort = NWEndpoint.Port(rawValue: port) else {
            throw ProxyError.badRequest("port \(port) is not valid")
        }

        let parameters = NWParameters.tcp
        parameters.allowLocalEndpointReuse = true

        // Loopback-only binding comes from `requiredLocalEndpoint`, which
        // already carries the port — passing `on:` as well is what NWListener
        // rejects with EINVAL.
        let listener: NWListener
        if allowLAN {
            listener = try NWListener(using: parameters, on: localPort)
        } else {
            parameters.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: localPort)
            listener = try NWListener(using: parameters)
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else { connection.cancel(); return }
            Task { await self.accept(connection) }
        }
        listener.start(queue: queue)
        self.listener = listener
    }

    func stop() {
        listener?.cancel()
        listener = nil
    }

    private func accept(_ connection: NWConnection) async {
        let stream = TCPStream(accepted: connection)
        do {
            try await stream.open()
            switch mode {
            case .socks5: try await handleSocks5(stream)
            case .http: try await handleHTTP(stream)
            }
        } catch {
            await stream.close()
        }
    }

    // MARK: - SOCKS5

    private func handleSocks5(_ client: TCPStream) async throws {
        let reader = StreamReader(client)

        let greeting = try await reader.readExactly(2)
        let bytes = [UInt8](greeting)
        guard bytes[0] == 0x05 else { throw ProxyError.badRequest("not SOCKS5") }
        _ = try await reader.readExactly(Int(bytes[1]))
        try await client.write(Data([0x05, 0x00])) // no authentication

        let head = try await reader.readExactly(4)
        let request = [UInt8](head)
        guard request[0] == 0x05 else { throw ProxyError.badRequest("bad SOCKS5 request") }
        guard request[1] == 0x01 else {
            try await client.write(socksReply(code: 0x07)) // command not supported
            await client.close()
            return
        }

        let type = request[3]
        let bodyLength: Int
        if type == SocksAddress.typeDomain {
            bodyLength = Int(try await reader.readByte()) + 2
        } else if let length = SocksAddress.bodyLength(type: type) {
            bodyLength = length
        } else {
            try await client.write(socksReply(code: 0x08)) // address type not supported
            await client.close()
            return
        }

        let body = try await reader.readExactly(bodyLength)
        guard let target = SocksAddress.decode(type: type, body: body) else {
            try await client.write(socksReply(code: 0x01))
            await client.close()
            return
        }

        let prefix = await reader.takeBuffered()
        await engine.serve(client: client, target: target, prefix: prefix) { result in
            switch result {
            case .success:
                try await client.write(self.socksReply(code: 0x00))
            case .failure(let error):
                let code: UInt8 = (error as? ProxyError) == .rejected ? 0x02 : 0x05
                try? await client.write(self.socksReply(code: code))
            }
        }
    }

    private func socksReply(code: UInt8) -> Data {
        Data([0x05, code, 0x00, 0x01, 0, 0, 0, 0, 0, 0])
    }

    // MARK: - HTTP

    private func handleHTTP(_ client: TCPStream) async throws {
        let reader = StreamReader(client)
        let requestLine = try await reader.readLine()
        let fields = requestLine.split(separator: " ")
        guard fields.count >= 3 else { throw ProxyError.badRequest("bad request line") }

        let method = String(fields[0]).uppercased()
        let uri = String(fields[1])
        let version = String(fields[2])

        var headers: [String] = []
        while true {
            let line = try await reader.readLine()
            if line.isEmpty { break }
            headers.append(line)
        }

        if method == "CONNECT" {
            guard let target = LocalProxyServer.parseAuthority(uri, defaultPort: 443) else {
                try await client.write(Data("HTTP/1.1 400 Bad Request\r\n\r\n".utf8))
                await client.close()
                return
            }
            let prefix = await reader.takeBuffered()
            await engine.serve(client: client, target: target, prefix: prefix) { result in
                switch result {
                case .success:
                    try await client.write(Data("HTTP/1.1 200 Connection Established\r\n\r\n".utf8))
                case .failure(let error):
                    let status = (error as? ProxyError) == .rejected
                        ? "HTTP/1.1 403 Forbidden" : "HTTP/1.1 502 Bad Gateway"
                    try? await client.write(Data("\(status)\r\n\r\n".utf8))
                }
            }
            return
        }

        // Plain (non-CONNECT) proxying: the URI is absolute, and the request has
        // to be rewritten to origin form before it is passed on.
        guard let url = URL(string: uri), let host = url.host else {
            try await client.write(Data("HTTP/1.1 400 Bad Request\r\n\r\n".utf8))
            await client.close()
            return
        }
        let port = UInt16(url.port ?? (url.scheme == "https" ? 443 : 80))
        let target = NetTarget(host: host, port: port)

        var path = url.path.isEmpty ? "/" : url.path
        if let query = url.query { path += "?\(query)" }

        var rebuilt = "\(method) \(path) \(version)\r\n"
        for header in headers where !header.lowercased().hasPrefix("proxy-connection:") {
            rebuilt += header + "\r\n"
        }
        rebuilt += "\r\n"

        var prefix = Data(rebuilt.utf8)
        prefix.append(await reader.takeBuffered())

        await engine.serve(client: client, target: target, prefix: prefix) { result in
            if case .failure(let error) = result {
                let status = (error as? ProxyError) == .rejected
                    ? "HTTP/1.1 403 Forbidden" : "HTTP/1.1 502 Bad Gateway"
                try? await client.write(Data("\(status)\r\n\r\n".utf8))
            }
        }
    }

    /// `host:port` from a CONNECT target or a Host header.
    static func parseAuthority(_ text: String, defaultPort: UInt16) -> NetTarget? {
        if text.hasPrefix("["), let close = text.firstIndex(of: "]") {
            let host = String(text[text.index(after: text.startIndex)..<close])
            let rest = text[text.index(after: close)...]
            let port = rest.hasPrefix(":") ? UInt16(rest.dropFirst()) ?? defaultPort : defaultPort
            return NetTarget(host: host, port: port)
        }
        let parts = text.split(separator: ":")
        if parts.count == 2, let port = UInt16(parts[1]) {
            return NetTarget(host: String(parts[0]), port: port)
        }
        guard !text.isEmpty, !text.contains(":") else { return nil }
        return NetTarget(host: text, port: defaultPort)
    }
}

extension ProxyError: Equatable {
    static func == (lhs: ProxyError, rhs: ProxyError) -> Bool {
        lhs.localizedDescription == rhs.localizedDescription
    }
}
