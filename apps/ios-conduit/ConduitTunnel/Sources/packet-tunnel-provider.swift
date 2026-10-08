import Foundation
import NetworkExtension

/// The tunnel process.
///
/// It boots from the shared container alone — by the time this runs, the app may
/// not even be alive. The sequence is the one every packet tunnel follows:
/// read the profile, stand up the engine, then hand the system a set of network
/// settings describing what the tunnel claims.
///
/// **What this one claims.** It installs `NEProxySettings` pointing at the local
/// listeners it just started, and claims no routes. So HTTP and HTTPS flow
/// through the rule engine, and nothing else is intercepted. A full client
/// claims `includedRoutes = [.default()]` instead and feeds the raw IP packets
/// through a userspace TCP/IP stack — see `attachPacketStack()` below, which is
/// the one seam where that would go.
class PacketTunnelProvider: NEPacketTunnelProvider {
    private var engine: ProxyEngine?
    private var listeners: [LocalProxyServer] = []
    private var startedAt = Date()

    override func startTunnel(options: [String: NSObject]?) async throws {
        let profile = ProfileStore.load() ?? .starter
        let engine = ProxyEngine(profile: profile, log: .shared)
        self.engine = engine
        startedAt = Date()

        let socks = LocalProxyServer(mode: .socks5, port: UInt16(profile.general.socksPort),
                                     allowLAN: false, engine: engine)
        let http = LocalProxyServer(mode: .http, port: UInt16(profile.general.httpPort),
                                    allowLAN: false, engine: engine)
        try socks.start()
        try http.start()
        listeners = [socks, http]

        try await setTunnelNetworkSettings(makeSettings(profile: profile))
    }

    override func stopTunnel(with reason: NEProviderStopReason) async {
        listeners.forEach { $0.stop() }
        listeners = []
        engine = nil
    }

    // MARK: - Network settings

    private func makeSettings(profile: Profile) -> NEPacketTunnelNetworkSettings {
        // The remote address is a label; nothing dials it.
        let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: "127.0.0.1")

        // A tunnel must present an interface even when it claims no routes.
        let ipv4 = NEIPv4Settings(addresses: ["198.18.0.1"], subnetMasks: ["255.255.255.0"])
        ipv4.includedRoutes = []            // ← claim everything here once a TCP/IP stack exists
        ipv4.excludedRoutes = [NEIPv4Route.default()]
        settings.ipv4Settings = ipv4

        let dns = NEDNSSettings(servers: profile.general.dnsServers)
        dns.matchDomains = [""]
        settings.dnsSettings = dns

        // The actual mechanism: point the system's proxy configuration at the
        // listeners started above, so every HTTP(S) flow arrives as a proxy
        // request already carrying its host name — no DNS interception needed.
        let proxy = NEProxySettings()
        let endpoint = NEProxyServer(address: "127.0.0.1", port: profile.general.httpPort)
        proxy.httpEnabled = true
        proxy.httpServer = endpoint
        proxy.httpsEnabled = true
        proxy.httpsServer = endpoint
        proxy.matchDomains = [""]
        proxy.exceptionList = ["127.0.0.1", "localhost", "*.local"]
        settings.proxySettings = proxy

        settings.mtu = 1500
        return settings
    }

    // MARK: - Where a userspace TCP/IP stack would attach

    /// Left deliberately unwired, and deliberately visible.
    ///
    /// With `includedRoutes = [.default()]` the system hands this process raw IP
    /// datagrams. Turning those into per-flow byte streams means embedding lwIP
    /// or gVisor's netstack: read here, push into the stack, and have the stack's
    /// accept callback call `engine.serve(...)` with the flow's target — the same
    /// entry point the SOCKS listener already uses. Everything downstream of that
    /// call is written and working; only the stack itself is missing.
    private func attachPacketStack() {
        packetFlow.readPackets { [weak self] packets, protocols in
            guard self != nil else { return }
            _ = packets
            _ = protocols
            // stack.input(packets) …
        }
    }

    // MARK: - IPC

    override func handleAppMessage(_ messageData: Data) async -> Data? {
        guard let request = TunnelRequest.decode(messageData) else { return nil }
        let log = ConnectionLog.shared

        switch request {
        case .status:
            let profile = engine?.profile
            let status = TunnelStatus(
                uploaded: log.totalUploaded,
                downloaded: log.totalDownloaded,
                activeConnections: log.activeCount,
                socksPort: profile?.general.socksPort ?? 0,
                httpPort: profile?.general.httpPort ?? 0,
                currentPolicy: profile.map { $0.name(for: $0.finalPolicy) } ?? "",
                lastError: nil
            )
            return TunnelResponse.status(status).encoded

        case .recentConnections(let limit):
            let summaries = log.entries.prefix(limit).map {
                TunnelConnectionSummary(target: $0.target, policy: $0.policy, reason: $0.reason,
                                        uploaded: $0.uploaded, downloaded: $0.downloaded,
                                        status: $0.status.rawValue)
            }
            return TunnelResponse.connections(Array(summaries)).encoded

        case .clearLog:
            log.clear()
            return TunnelResponse.ok.encoded

        case .reloadProfile:
            // Rebinding the listeners is the only safe way to adopt new ports.
            let profile = ProfileStore.load() ?? .starter
            listeners.forEach { $0.stop() }
            let engine = ProxyEngine(profile: profile, log: log)
            self.engine = engine
            let socks = LocalProxyServer(mode: .socks5, port: UInt16(profile.general.socksPort),
                                         allowLAN: false, engine: engine)
            let http = LocalProxyServer(mode: .http, port: UInt16(profile.general.httpPort),
                                        allowLAN: false, engine: engine)
            try? socks.start()
            try? http.start()
            listeners = [socks, http]
            try? await setTunnelNetworkSettings(makeSettings(profile: profile))
            return TunnelResponse.ok.encoded
        }
    }
}
