import Foundation
import Network

enum ProxyError: LocalizedError {
    case closed
    case rejected
    case handshake(String)
    case unsupported(String)
    case badRequest(String)

    var errorDescription: String? {
        switch self {
        case .closed: return "The connection closed."
        case .rejected: return "Rejected by a rule."
        case .handshake(let detail): return "Handshake failed: \(detail)"
        case .unsupported(let detail): return "Unsupported: \(detail)"
        case .badRequest(let detail): return "Bad request: \(detail)"
        }
    }
}

/// A duplex byte pipe. Everything downstream of the rule engine — a raw socket,
/// an encrypted Shadowsocks session, the client side of the local listener —
/// is one of these, which is what lets `relay` be written once.
protocol ProxyStream: AnyObject {
    func write(_ data: Data) async throws
    /// The next chunk, or `nil` at end of stream.
    func read() async throws -> Data?
    func close() async
}

/// Guards a continuation so a Network framework callback can only resume it once.
private final class ResumeBox<Value>: @unchecked Sendable {
    private var continuation: CheckedContinuation<Value, Error>?
    private let lock = NSLock()

    init(_ continuation: CheckedContinuation<Value, Error>) {
        self.continuation = continuation
    }

    func succeed(_ value: Value) {
        lock.lock()
        let pending = continuation
        continuation = nil
        lock.unlock()
        pending?.resume(returning: value)
    }

    func fail(_ error: Error) {
        lock.lock()
        let pending = continuation
        continuation = nil
        lock.unlock()
        pending?.resume(throwing: error)
    }
}

struct TLSConfig: Sendable {
    var serverName: String
    var skipCertVerify: Bool
}

/// A TCP connection, with optional TLS, presented as async reads and writes.
actor TCPStream: ProxyStream {
    private static let queue = DispatchQueue(label: "com.arthurcode.conduit.tcp", attributes: .concurrent)

    private let connection: NWConnection
    private var opened = false
    private var closed = false

    /// Wraps a connection handed over by `NWListener` — already on its way up.
    init(accepted connection: NWConnection) {
        self.connection = connection
    }

    init(host: String, port: UInt16, tls: TLSConfig?, connectTimeout: Double) {
        let tcp = NWProtocolTCP.Options()
        tcp.connectionTimeout = Int(connectTimeout.rounded())
        tcp.noDelay = true

        let parameters: NWParameters
        if let tls {
            parameters = NWParameters(tls: TCPStream.tlsOptions(tls), tcp: tcp)
        } else {
            parameters = NWParameters(tls: nil, tcp: tcp)
        }

        // A proxy client dials its own outbounds. Left at the default, Network
        // framework quietly hands them to whatever proxy the system has
        // configured — which mangles plain HTTP, and in the tunnel would loop
        // straight back into this app's own listener.
        parameters.preferNoProxies = true

        let endpoint = NWEndpoint.Port(rawValue: port) ?? NWEndpoint.Port(rawValue: 443)!
        connection = NWConnection(host: NWEndpoint.Host(host), port: endpoint, using: parameters)
    }

    private static func tlsOptions(_ config: TLSConfig) -> NWProtocolTLS.Options {
        let options = NWProtocolTLS.Options()
        let security = options.securityProtocolOptions
        if !config.serverName.isEmpty {
            sec_protocol_options_set_tls_server_name(security, config.serverName)
        }
        if config.skipCertVerify {
            // Deliberate, opt-in, and surfaced in the editor as "skip certificate
            // verification" — some nodes front self-signed certificates.
            sec_protocol_options_set_verify_block(security, { _, _, complete in
                complete(true)
            }, TCPStream.queue)
        }
        return options
    }

    func open() async throws {
        guard !opened else { return }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            let box = ResumeBox(continuation)
            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    box.succeed(())
                case .failed(let error):
                    box.fail(error)
                case .waiting(let error):
                    // Network framework would retry forever; a dial should not.
                    box.fail(error)
                case .cancelled:
                    box.fail(ProxyError.closed)
                default:
                    break
                }
            }
            connection.start(queue: TCPStream.queue)
        }
        opened = true
        connection.stateUpdateHandler = nil
    }

    func write(_ data: Data) async throws {
        guard !data.isEmpty else { return }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            let box = ResumeBox(continuation)
            connection.send(content: data, completion: .contentProcessed { error in
                if let error { box.fail(error) } else { box.succeed(()) }
            })
        }
    }

    func read() async throws -> Data? {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Data?, Error>) in
            let box = ResumeBox(continuation)
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, isComplete, error in
                if let error {
                    box.fail(error)
                } else if let data, !data.isEmpty {
                    box.succeed(data)
                } else {
                    // `minimumIncompleteLength: 1` means no data can only mean
                    // the peer is done, whether or not `isComplete` says so.
                    _ = isComplete
                    box.succeed(nil)
                }
            }
        }
    }

    func close() {
        guard !closed else { return }
        closed = true
        connection.cancel()
    }
}

/// Buffered reading on top of a `ProxyStream`, for the handshake phases that
/// need exact byte counts or a CRLF-terminated line.
actor StreamReader {
    private let stream: ProxyStream
    private var buffer = Data()

    init(_ stream: ProxyStream) {
        self.stream = stream
    }

    func readExactly(_ count: Int) async throws -> Data {
        while buffer.count < count {
            guard let chunk = try await stream.read(), !chunk.isEmpty else { throw ProxyError.closed }
            buffer.append(chunk)
        }
        let head = buffer.prefix(count)
        buffer.removeFirst(count)
        return Data(head)
    }

    func readByte() async throws -> UInt8 {
        let data = try await readExactly(1)
        return data[data.startIndex]
    }

    /// Reads up to and including CRLF, returning the line without it.
    func readLine(limit: Int = 8192) async throws -> String {
        while true {
            if let range = buffer.range(of: Data([0x0d, 0x0a])) {
                let line = buffer[buffer.startIndex..<range.lowerBound]
                let text = String(data: Data(line), encoding: .utf8) ?? ""
                buffer.removeSubrange(buffer.startIndex..<range.upperBound)
                return text
            }
            guard buffer.count < limit else { throw ProxyError.badRequest("header too long") }
            guard let chunk = try await stream.read() else { throw ProxyError.closed }
            buffer.append(chunk)
        }
    }

    /// Whatever has been read ahead of the handshake — the client's first
    /// payload bytes usually arrive in the same packet and must not be dropped.
    func takeBuffered() -> Data {
        let pending = buffer
        buffer = Data()
        return pending
    }
}

/// Pumps both directions until either side finishes, then tears both down.
func relay(client: ProxyStream,
           remote: ProxyStream,
           onTraffic: @escaping @Sendable (_ uploaded: Int, _ downloaded: Int) -> Void) async {
    await withTaskGroup(of: Void.self) { group in
        group.addTask {
            while true {
                guard let chunk = try? await client.read(), !chunk.isEmpty else { break }
                guard (try? await remote.write(chunk)) != nil else { break }
                onTraffic(chunk.count, 0)
            }
            await remote.close()
        }
        group.addTask {
            while true {
                guard let chunk = try? await remote.read(), !chunk.isEmpty else { break }
                guard (try? await client.write(chunk)) != nil else { break }
                onTraffic(0, chunk.count)
            }
            await client.close()
        }
        await group.waitForAll()
    }
    await client.close()
    await remote.close()
}
