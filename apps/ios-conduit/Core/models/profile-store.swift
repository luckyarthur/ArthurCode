import Combine
import Foundation

/// Where the app and the tunnel process meet.
///
/// The App Group container is the real answer. It needs the
/// `com.apple.security.application-groups` entitlement, which needs signing —
/// so an unsigned simulator build silently falls back to the app's own
/// Documents directory. The app still works there; only the extension, which
/// cannot run unsigned anyway, would be cut off.
enum SharedContainer {
    static let appGroupID = "group.com.arthurcode.conduit"

    static let isShared: Bool = {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupID) != nil
    }()

    static let directory: URL = {
        if let shared = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupID) {
            return shared
        }
        return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }()

    static var profileURL: URL { directory.appendingPathComponent("profile.json") }
    static var geoipDirectory: URL { directory.appendingPathComponent("geoip", isDirectory: true) }
    static var ruleSetDirectory: URL { directory.appendingPathComponent("rulesets", isDirectory: true) }
}

/// Reads and writes the profile document. The app observes it; the extension
/// just calls `load()` once at start-up.
final class ProfileStore: ObservableObject {
    static let shared = ProfileStore()

    @Published var profile: Profile {
        didSet { if profile != oldValue { save() } }
    }

    /// Latency in milliseconds per node, most recent probe wins. Runtime state,
    /// deliberately not part of the saved document.
    @Published var latency: [UUID: Int] = [:]

    private init() {
        profile = ProfileStore.load() ?? .starter
    }

    static func load() -> Profile? {
        guard let data = try? Data(contentsOf: SharedContainer.profileURL) else { return nil }
        return try? JSONDecoder().decode(Profile.self, from: data)
    }

    func save() {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? encoder.encode(profile) else { return }
        try? data.write(to: SharedContainer.profileURL, options: .atomic)
    }

    func reload() {
        if let loaded = ProfileStore.load() { profile = loaded }
    }

    // MARK: Convenience mutations used by the views

    func addServer(_ server: ProxyServer) {
        profile.add(server: server)
    }

    func removeServers(at offsets: IndexSet) {
        let ids = offsets.map { profile.servers[$0].id }
        for id in ids { profile.removeServer(id) }
    }

    func update(_ server: ProxyServer) {
        guard let index = profile.servers.firstIndex(where: { $0.id == server.id }) else { return }
        profile.servers[index] = server
    }

    /// Replaces every node that came from this subscription, keeping the ids of
    /// nodes whose address is unchanged so group membership survives a refresh.
    func merge(nodes: [ProxyServer], for subscriptionID: UUID) {
        var incoming = nodes
        let existing = profile.servers.filter { $0.subscriptionID == subscriptionID }

        for index in incoming.indices {
            if let match = existing.first(where: {
                $0.host == incoming[index].host && $0.port == incoming[index].port && $0.proto == incoming[index].proto
            }) {
                incoming[index].id = match.id
            }
        }

        let keptIDs = Set(incoming.map(\.id))
        for stale in existing where !keptIDs.contains(stale.id) {
            profile.removeServer(stale.id)
        }

        for node in incoming {
            if let index = profile.servers.firstIndex(where: { $0.id == node.id }) {
                profile.servers[index] = node
            } else {
                profile.add(server: node)
            }
        }

        if let index = profile.subscriptions.firstIndex(where: { $0.id == subscriptionID }) {
            profile.subscriptions[index].lastUpdated = Date()
            profile.subscriptions[index].lastNodeCount = incoming.count
            profile.subscriptions[index].lastError = nil
        }
    }

    func recordSubscriptionError(_ message: String, for subscriptionID: UUID) {
        guard let index = profile.subscriptions.firstIndex(where: { $0.id == subscriptionID }) else { return }
        profile.subscriptions[index].lastError = message
    }
}
