import Foundation

struct RuleMatch: Sendable {
    var policy: Policy
    /// The rule that decided it, in text form — what the log line shows.
    var reason: String
}

/// Ordered, first-match-wins rule matching.
///
/// The list is *compiled* once per configuration change rather than walked as
/// strings per connection: consecutive suffix rules that share a policy collapse
/// into one trie, consecutive exact-domain rules into one set. A 10,000-line
/// list then costs a handful of lookups instead of 10,000 comparisons, which is
/// the difference between a usable client and a slow one.
final class RuleEngine: @unchecked Sendable {
    private enum Matcher {
        case domains(Set<String>)
        case suffixes(DomainTrie)
        case keyword(String)
        case network(IPRange)
        case geoip(String)
        case port(UInt16)
        case ruleSet(String)
        case always
    }

    private struct Compiled {
        let matcher: Matcher
        let policy: Policy
        let reason: String
        let noResolve: Bool
        let needsAddress: Bool
    }

    private let compiled: [Compiled]
    private let bypassLAN: Bool
    let finalPolicy: Policy

    init(profile: Profile) {
        bypassLAN = profile.general.bypassLAN
        finalPolicy = profile.finalPolicy

        var output: [Compiled] = []
        var index = 0
        let rules = profile.rules.filter(\.enabled)

        while index < rules.count {
            let rule = rules[index]

            switch rule.type {
            case .domain, .domainSuffix:
                // Absorb the whole run of same-type, same-policy rules.
                var run: [String] = []
                let type = rule.type
                let policy = rule.policy
                while index < rules.count, rules[index].type == type, rules[index].policy == policy {
                    run.append(rules[index].value)
                    index += 1
                }
                let reason = "\(type.rawValue),\(run.count == 1 ? run[0] : "\(run.count) entries")"
                if type == .domain {
                    output.append(Compiled(matcher: .domains(Set(run.map { $0.lowercased() })),
                                           policy: policy, reason: reason,
                                           noResolve: true, needsAddress: false))
                } else {
                    let trie = DomainTrie()
                    run.forEach { trie.insert($0) }
                    output.append(Compiled(matcher: .suffixes(trie), policy: policy, reason: reason,
                                           noResolve: true, needsAddress: false))
                }
                continue

            case .domainKeyword:
                output.append(Compiled(matcher: .keyword(rule.value.lowercased()), policy: rule.policy,
                                       reason: rule.text, noResolve: true, needsAddress: false))
            case .ipCIDR, .ipCIDR6:
                guard let range = IPRange(cidr: rule.value) else { index += 1; continue }
                output.append(Compiled(matcher: .network(range), policy: rule.policy, reason: rule.text,
                                       noResolve: rule.noResolve, needsAddress: true))
            case .geoip:
                output.append(Compiled(matcher: .geoip(rule.value.uppercased()), policy: rule.policy,
                                       reason: rule.text, noResolve: rule.noResolve, needsAddress: true))
            case .dstPort:
                guard let port = UInt16(rule.value) else { index += 1; continue }
                output.append(Compiled(matcher: .port(port), policy: rule.policy, reason: rule.text,
                                       noResolve: true, needsAddress: false))
            case .ruleSet:
                output.append(Compiled(matcher: .ruleSet(rule.value), policy: rule.policy,
                                       reason: rule.text, noResolve: rule.noResolve, needsAddress: false))
            case .finalRule:
                output.append(Compiled(matcher: .always, policy: rule.policy, reason: "FINAL",
                                       noResolve: true, needsAddress: false))
            }
            index += 1
        }

        compiled = output
    }

    /// Resolution is lazy: the DNS lookup happens only when a rule actually
    /// needs an address and hasn't been told not to.
    func match(_ target: NetTarget) async -> RuleMatch {
        let host = target.host.lowercased()
        var address = target.literalAddress

        if bypassLAN, let address, address.isPrivate {
            return RuleMatch(policy: .direct, reason: "LAN bypass")
        }

        var didResolve = address != nil

        for rule in compiled {
            if rule.needsAddress, address == nil {
                if rule.noResolve || didResolve { continue }
                address = await DNSResolver.shared.resolve(target.host)
                didResolve = true
                if bypassLAN, let address, address.isPrivate {
                    return RuleMatch(policy: .direct, reason: "LAN bypass")
                }
                if address == nil { continue }
            }

            let hit: Bool
            switch rule.matcher {
            case .domains(let set): hit = set.contains(host)
            case .suffixes(let trie): hit = trie.contains(host)
            case .keyword(let keyword): hit = host.contains(keyword)
            case .network(let range): hit = address.map { range.contains($0) } ?? false
            case .geoip(let country): hit = address.map { GeoIPDatabase.shared.contains($0, country: country) } ?? false
            case .port(let port): hit = target.port == port
            case .ruleSet(let name):
                hit = RuleSetStore.shared.ruleSet(named: name).matches(host: host, address: address)
            case .always: hit = true
            }

            if hit { return RuleMatch(policy: rule.policy, reason: rule.reason) }
        }

        return RuleMatch(policy: finalPolicy, reason: "no rule matched")
    }
}
