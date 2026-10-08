import Foundation

/// Reversed-label trie for `DOMAIN-SUFFIX` matching.
///
/// A rule list can hold tens of thousands of suffixes; walking them per
/// connection is the thing that makes a naïve engine feel slow. Storing labels
/// right-to-left turns the whole list into one walk whose depth is the number of
/// labels in the *host*, not the number of rules.
final class DomainTrie: @unchecked Sendable {
    private final class Node {
        var children: [Substring: Node] = [:]
        var terminal = false
    }

    private let root = Node()
    private(set) var count = 0

    /// Suffixes are stored with their labels reversed, so `com → example` holds
    /// the rule `DOMAIN-SUFFIX,example.com`.
    func insert(_ domain: String) {
        let cleaned = DomainTrie.normalise(domain)
        guard !cleaned.isEmpty else { return }
        var node = root
        for label in cleaned.split(separator: ".").reversed() {
            if let next = node.children[label] {
                node = next
            } else {
                let next = Node()
                node.children[label] = next
                node = next
            }
        }
        if !node.terminal {
            node.terminal = true
            count += 1
        }
    }

    /// True when any stored suffix is a label-aligned suffix of `host`, so
    /// `example.com` matches `a.example.com` but never `notexample.com`.
    func contains(_ host: String) -> Bool {
        let cleaned = DomainTrie.normalise(host)
        guard !cleaned.isEmpty else { return false }
        var node = root
        for label in cleaned.split(separator: ".").reversed() {
            guard let next = node.children[label] else { return false }
            node = next
            if node.terminal { return true }
        }
        return false
    }

    private static func normalise(_ domain: String) -> String {
        var value = domain.lowercased()
        if value.hasPrefix("*.") { value.removeFirst(2) }
        if value.hasPrefix("+.") { value.removeFirst(2) }
        while value.hasPrefix(".") { value.removeFirst() }
        while value.hasSuffix(".") { value.removeLast() }
        return value
    }
}
