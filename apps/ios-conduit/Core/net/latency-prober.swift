import Foundation

/// Latency measurement, in the two flavours real clients offer.
///
/// A *TCP ping* times the handshake to the node itself — cheap, and enough to
/// rank nodes. A *URL test* dials the node and fetches a known 204 endpoint
/// through it, which is slower but is the only thing that proves the node
/// actually forwards traffic, and it is what `url-test` groups should trust.
enum LatencyProber {
    static func tcpPing(server: ProxyServer, timeout: Double = 5) async -> Int? {
        let start = Date()
        let stream = TCPStream(host: server.host, port: server.port, tls: nil, connectTimeout: timeout)
        do {
            try await stream.open()
            let elapsed = Date().timeIntervalSince(start)
            await stream.close()
            return Int(elapsed * 1000)
        } catch {
            await stream.close()
            return nil
        }
    }

    static func urlTest(server: ProxyServer, settings: GeneralSettings) async -> Int? {
        guard server.proto.canDial,
              let url = URL(string: settings.latencyTestURL),
              let host = url.host
        else { return nil }

        let port = UInt16(url.port ?? (url.scheme == "https" ? 443 : 80))
        let target = NetTarget(host: host, port: port)
        let start = Date()

        do {
            let outbound = try OutboundFactory.make(for: .server(server))
            let stream = try await outbound.connect(to: target, settings: settings)
            defer { Task { await stream.close() } }

            let path = url.path.isEmpty ? "/" : url.path
            let request = "GET \(path) HTTP/1.1\r\nHost: \(host)\r\nUser-Agent: Conduit/1.0\r\nConnection: close\r\n\r\n"
            try await stream.write(Data(request.utf8))

            let reader = StreamReader(stream)
            let statusLine = try await reader.readLine()
            guard statusLine.hasPrefix("HTTP/") else { return nil }
            return Int(Date().timeIntervalSince(start) * 1000)
        } catch {
            return nil
        }
    }

    /// Probes many nodes at once — bounded, because a subscription can hold
    /// hundreds and opening them all at once is its own kind of failure.
    static func probeAll(_ servers: [ProxyServer],
                         settings: GeneralSettings,
                         concurrency: Int = 8,
                         report: @escaping @Sendable (UUID, Int?) -> Void) async {
        var index = 0
        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<min(concurrency, servers.count) {
                guard index < servers.count else { break }
                let server = servers[index]
                index += 1
                group.addTask { report(server.id, await tcpPing(server: server, timeout: settings.connectTimeout)) }
            }
            while await group.next() != nil {
                guard index < servers.count else { continue }
                let server = servers[index]
                index += 1
                group.addTask { report(server.id, await tcpPing(server: server, timeout: settings.connectTimeout)) }
            }
        }
    }
}
