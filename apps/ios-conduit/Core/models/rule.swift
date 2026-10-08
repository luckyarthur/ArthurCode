import Foundation

enum RuleType: String, Codable, CaseIterable, Identifiable, Sendable {
    case domain = "DOMAIN"
    case domainSuffix = "DOMAIN-SUFFIX"
    case domainKeyword = "DOMAIN-KEYWORD"
    case ipCIDR = "IP-CIDR"
    case ipCIDR6 = "IP-CIDR6"
    case geoip = "GEOIP"
    case dstPort = "DST-PORT"
    case ruleSet = "RULE-SET"
    case finalRule = "FINAL"

    var id: String { rawValue }

    /// `FINAL` is the catch-all and carries no value.
    var takesValue: Bool { self != .finalRule }

    /// Whether matching this rule needs the target resolved to an address first.
    /// Domain rules can be answered from the request alone; address rules cannot.
    var needsAddress: Bool {
        switch self {
        case .ipCIDR, .ipCIDR6, .geoip: return true
        default: return false
        }
    }

    var placeholder: String {
        switch self {
        case .domain: return "example.com"
        case .domainSuffix: return "example.com"
        case .domainKeyword: return "example"
        case .ipCIDR: return "192.168.0.0/16"
        case .ipCIDR6: return "fc00::/7"
        case .geoip: return "CN"
        case .dstPort: return "443"
        case .ruleSet: return "private"
        case .finalRule: return ""
        }
    }
}

struct Rule: Codable, Identifiable, Hashable, Sendable {
    var id = UUID()
    var type: RuleType = .domainSuffix
    var value: String = ""
    var policy: Policy = .direct
    var enabled: Bool = true
    /// `IP-CIDR,…,no-resolve` — don't do a DNS lookup just to test this rule.
    var noResolve: Bool = false

    /// The Surge/Shadowrocket text form, which is also what rule-set files use.
    var text: String {
        var parts = [type.rawValue]
        if type.takesValue { parts.append(value) }
        parts.append(policy.token)
        if noResolve { parts.append("no-resolve") }
        return parts.joined(separator: ",")
    }

    /// Parses one line of a rule list. `policyResolver` maps the trailing policy
    /// name (`DIRECT`, `PROXY:<uuid>`, or a group name) onto a `Policy`.
    static func parse(line: String, policyResolver: (String) -> Policy?) -> Rule? {
        let stripped = line.prefix { $0 != "#" && $0 != ";" }.trimmingCharacters(in: .whitespaces)
        guard !stripped.isEmpty else { return nil }

        var fields = stripped.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        guard fields.count >= 2, let type = RuleType(rawValue: fields[0].uppercased()) else { return nil }

        var noResolve = false
        if fields.last?.lowercased() == "no-resolve" {
            noResolve = true
            fields.removeLast()
        }

        let value = type.takesValue && fields.count >= 3 ? fields[1] : ""
        guard let policyField = fields.last, let policy = policyResolver(policyField) else { return nil }
        guard !type.takesValue || !value.isEmpty else { return nil }

        return Rule(type: type, value: value, policy: policy, noResolve: noResolve)
    }
}

/// A named list of rule bodies loaded from a file — the `RULE-SET` target.
/// Kept as parsed matchers rather than lines, because the extension pays for
/// every byte it holds.
struct RuleSet: Sendable {
    let name: String
    let domains: Set<String>
    let suffixTrie: DomainTrie
    let keywords: [String]
    let networks: [IPRange]

    static let empty = RuleSet(name: "", domains: [], suffixTrie: DomainTrie(), keywords: [], networks: [])

    static func parse(name: String, text: String) -> RuleSet {
        var domains: Set<String> = []
        let trie = DomainTrie()
        var keywords: [String] = []
        var networks: [IPRange] = []

        for raw in text.split(whereSeparator: \.isNewline) {
            let line = raw.prefix { $0 != "#" }.trimmingCharacters(in: .whitespaces)
            guard !line.isEmpty else { continue }
            let fields = line.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            guard fields.count >= 2 else { continue }
            let body = fields[1]
            switch fields[0].uppercased() {
            case "DOMAIN": domains.insert(body.lowercased())
            case "DOMAIN-SUFFIX": trie.insert(body)
            case "DOMAIN-KEYWORD": keywords.append(body.lowercased())
            case "IP-CIDR", "IP-CIDR6":
                if let range = IPRange(cidr: body) { networks.append(range) }
            default: continue
            }
        }
        return RuleSet(name: name, domains: domains, suffixTrie: trie, keywords: keywords, networks: networks)
    }

    func matches(host: String?, address: IPAddressValue?) -> Bool {
        if let host {
            let lower = host.lowercased()
            if domains.contains(lower) { return true }
            if suffixTrie.contains(lower) { return true }
            if keywords.contains(where: { lower.contains($0) }) { return true }
        }
        if let address, networks.contains(where: { $0.contains(address) }) { return true }
        return false
    }
}
