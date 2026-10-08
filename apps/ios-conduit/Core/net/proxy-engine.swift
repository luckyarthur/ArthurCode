import Foundation

/// The part that is the same whether it is driven by the local listener or by
/// the tunnel process: take a target, ask the rules what to do with it, dial the
/// outbound that answers, and pump bytes.
final class ProxyEngine: @unchecked Sendable {
    let profile: Profile
    private let rules: RuleEngine
    private let log: ConnectionLog
    private let latency: [UUID: Int]

    init(profile: Profile, log: ConnectionLog = .shared, latency: [UUID: Int] = [:]) {
        self.profile = profile
        self.rules = RuleEngine(profile: profile)
        self.log = log
        self.latency = latency
    }

    struct Decision {
        var match: RuleMatch
        var resolved: ResolvedPolicy
        var label: String
    }

    func decide(_ target: NetTarget) async -> Decision {
        let match = await rules.match(target)
        let resolved = profile.resolve(match.policy, latency: latency)
        return Decision(match: match, resolved: resolved, label: profile.name(for: match.policy))
    }

    /// Runs a client connection to completion. `prefix` is anything the inbound
    /// handshake read past the request — usually the first payload bytes.
    func serve(client: ProxyStream,
               target: NetTarget,
               prefix: Data,
               respond: (Result<Void, Error>) async throws -> Void) async {
        let decision = await decide(target)
        let entryID = log.begin(target: target,
                                policy: decision.resolved.label,
                                reason: decision.match.reason)

        if case .reject = decision.resolved {
            try? await respond(.failure(ProxyError.rejected))
            log.finish(entryID, status: .rejected)
            await client.close()
            return
        }

        do {
            let outbound = try OutboundFactory.make(for: decision.resolved)
            let remote = try await outbound.connect(to: target, settings: profile.general)
            try await respond(.success(()))

            if !prefix.isEmpty {
                try await remote.write(prefix)
                log.addTraffic(entryID, uploaded: prefix.count, downloaded: 0)
            }

            await relay(client: client, remote: remote) { [log] uploaded, downloaded in
                log.addTraffic(entryID, uploaded: uploaded, downloaded: downloaded)
            }
            log.finish(entryID, status: .closed)
        } catch {
            try? await respond(.failure(error))
            log.finish(entryID, status: .failed, detail: error.localizedDescription)
            await client.close()
        }
    }
}
