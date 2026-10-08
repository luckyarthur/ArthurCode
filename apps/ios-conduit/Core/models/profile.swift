import Foundation

struct GeneralSettings: Codable, Hashable, Sendable {
    var socksPort: Int = 1080
    var httpPort: Int = 8080
    /// Bind the local listeners to 0.0.0.0 so other devices can use them.
    var allowLAN: Bool = false
    /// Send RFC1918 / loopback destinations straight out, before the rule list.
    var bypassLAN: Bool = true
    var dnsServers: [String] = ["1.1.1.1", "8.8.8.8"]
    var latencyTestURL: String = "http://cp.cloudflare.com/generate_204"
    var connectTimeout: Double = 8
    var logLevel: LogLevel = .info

    enum LogLevel: String, Codable, CaseIterable, Identifiable, Sendable {
        case quiet, info, verbose
        var id: String { rawValue }
        var label: String { rawValue.capitalized }
    }
}

/// The whole configuration, as one serialisable document — because the tunnel
/// process can only ever read it as a file.
struct Profile: Codable, Hashable, Sendable {
    var servers: [ProxyServer] = []
    var groups: [ProxyGroup] = []
    var rules: [Rule] = []
    var subscriptions: [Subscription] = []
    var general = GeneralSettings()

    // MARK: Lookup

    func server(_ id: UUID) -> ProxyServer? { servers.first { $0.id == id } }
    func group(_ id: UUID) -> ProxyGroup? { groups.first { $0.id == id } }

    /// The catch-all, or `.direct` if somebody deleted it.
    var finalPolicy: Policy {
        rules.last(where: { $0.type == .finalRule && $0.enabled })?.policy ?? .direct
    }

    func name(for policy: Policy) -> String {
        switch policy {
        case .direct: return "DIRECT"
        case .reject: return "REJECT"
        case .proxy(let id): return server(id)?.displayName ?? "(deleted node)"
        case .group(let id): return group(id)?.name ?? "(deleted group)"
        }
    }

    /// Collapses groups down to a concrete decision. `latency` supplies the
    /// measurements `url-test` and `fallback` groups pick with; an empty map
    /// makes them behave like `select`.
    func resolve(_ policy: Policy, latency: [UUID: Int] = [:], depth: Int = 0) -> ResolvedPolicy {
        guard depth < 8 else { return .direct } // a group cycle is a config bug, not a crash
        switch policy {
        case .direct:
            return .direct
        case .reject:
            return .reject
        case .proxy(let id):
            guard let server = server(id) else { return .direct }
            return .server(server)
        case .group(let id):
            guard let group = group(id), !group.members.isEmpty else { return .direct }
            let chosen: Policy
            switch group.kind {
            case .select:
                chosen = group.selected.flatMap { group.members.contains($0) ? $0 : nil } ?? group.members[0]
            case .urlTest:
                chosen = group.members.min { lhs, rhs in
                    latencyValue(lhs, latency: latency) < latencyValue(rhs, latency: latency)
                } ?? group.members[0]
            case .fallback:
                chosen = group.members.first { latencyValue($0, latency: latency) < Int.max } ?? group.members[0]
            }
            return resolve(chosen, latency: latency, depth: depth + 1)
        }
    }

    private func latencyValue(_ policy: Policy, latency: [UUID: Int]) -> Int {
        switch policy {
        case .direct, .reject: return 0
        case .proxy(let id): return latency[id] ?? Int.max
        case .group(let id):
            guard let group = group(id) else { return Int.max }
            return group.members.map { latencyValue($0, latency: latency) }.min() ?? Int.max
        }
    }

    // MARK: Editing

    /// Adds a node and, so it is reachable straight away, drops it into the
    /// first select group.
    mutating func add(server: ProxyServer) {
        servers.append(server)
        if let index = groups.firstIndex(where: { $0.kind == .select }) {
            groups[index].members.append(.proxy(server.id))
            if groups[index].selectedToken == nil {
                groups[index].selectedToken = Policy.proxy(server.id).token
            }
        }
    }

    /// Removes a node along with every reference to it, so no rule is left
    /// pointing at nothing.
    mutating func removeServer(_ id: UUID) {
        servers.removeAll { $0.id == id }
        let dead = Policy.proxy(id)
        for index in groups.indices {
            groups[index].members.removeAll { $0 == dead }
            if groups[index].selectedToken == dead.token {
                groups[index].selectedToken = groups[index].members.first?.token
            }
        }
        for index in rules.indices where rules[index].policy == dead {
            rules[index].policy = .direct
        }
    }

    static var starter: Profile {
        let group = ProxyGroup(name: "Proxy", kind: .select, members: [])
        let proxy = Policy.group(group.id)
        return Profile(
            servers: [],
            groups: [group],
            rules: [
                Rule(type: .domainSuffix, value: "local", policy: .direct),
                Rule(type: .ipCIDR, value: "192.168.0.0/16", policy: .direct, noResolve: true),
                Rule(type: .ipCIDR, value: "10.0.0.0/8", policy: .direct, noResolve: true),
                Rule(type: .ipCIDR, value: "127.0.0.0/8", policy: .direct, noResolve: true),
                Rule(type: .domainKeyword, value: "doubleclick", policy: .reject),
                Rule(type: .domainSuffix, value: "googlesyndication.com", policy: .reject),
                Rule(type: .domainSuffix, value: "apple.com", policy: .direct),
                Rule(type: .domainSuffix, value: "icloud.com", policy: .direct),
                Rule(type: .geoip, value: "CN", policy: .direct, noResolve: false),
                Rule(type: .finalRule, value: "", policy: proxy),
            ],
            subscriptions: [],
            general: GeneralSettings()
        )
    }
}

/// A policy with every group collapsed away — what the engine dials on.
enum ResolvedPolicy: Hashable, Sendable {
    case direct
    case reject
    case server(ProxyServer)

    var label: String {
        switch self {
        case .direct: return "DIRECT"
        case .reject: return "REJECT"
        case .server(let server): return server.displayName
        }
    }
}
