import Foundation

/// Country lookup for `GEOIP` rules.
///
/// Lists are plain CIDR-per-line files named `geoip-<cc>.txt`, read from the
/// bundle first and then from the shared container — so a user-imported full
/// list transparently replaces the abbreviated one that ships with the app.
/// Ranges are bucketed by their first octet, which turns the lookup into a
/// scan of a few dozen entries instead of the whole table.
final class GeoIPDatabase: @unchecked Sendable {
    static let shared = GeoIPDatabase()

    private var tables: [String: [UInt8: [IPRange]]] = [:]
    private var loaded: Set<String> = []
    private let lock = NSLock()

    private init() {}

    func contains(_ address: IPAddressValue, country: String) -> Bool {
        let code = country.uppercased()
        let table = table(for: code)
        guard case .v4(let value) = address else {
            // v6 lists are rare; fall back to a linear scan of whatever is loaded.
            return table.values.contains { ranges in ranges.contains { $0.contains(address) } }
        }
        let bucket = UInt8(truncatingIfNeeded: value >> 24)
        guard let ranges = table[bucket] else { return false }
        return ranges.contains { $0.contains(address) }
    }

    func rangeCount(country: String) -> Int {
        table(for: country.uppercased()).values.reduce(0) { $0 + $1.count }
    }

    /// Stores a list imported by the user and drops the cached table for it.
    func importList(_ text: String, country: String) throws {
        let code = country.uppercased()
        try FileManager.default.createDirectory(at: SharedContainer.geoipDirectory,
                                                withIntermediateDirectories: true)
        let url = SharedContainer.geoipDirectory.appendingPathComponent("geoip-\(code.lowercased()).txt")
        try Data(text.utf8).write(to: url, options: .atomic)
        lock.lock()
        tables[code] = nil
        loaded.remove(code)
        lock.unlock()
    }

    private func table(for code: String) -> [UInt8: [IPRange]] {
        lock.lock()
        defer { lock.unlock() }
        if loaded.contains(code) { return tables[code] ?? [:] }

        let name = "geoip-\(code.lowercased()).txt"
        var text = ""
        let imported = SharedContainer.geoipDirectory.appendingPathComponent(name)
        if let contents = try? String(contentsOf: imported, encoding: .utf8) {
            text = contents
        } else if let url = Bundle.main.url(forResource: "geoip-\(code.lowercased())", withExtension: "txt"),
                  let contents = try? String(contentsOf: url, encoding: .utf8) {
            text = contents
        }

        var table: [UInt8: [IPRange]] = [:]
        for raw in text.split(whereSeparator: \.isNewline) {
            // `prefix(while:)` rather than `split(separator: "#")` — a line that
            // is nothing but a comment marker splits to an empty array.
            let line = raw.prefix { $0 != "#" }.trimmingCharacters(in: .whitespaces)
            guard !line.isEmpty, let range = IPRange(cidr: line) else { continue }
            switch range.base {
            case .v4(let value):
                let bucket = UInt8(truncatingIfNeeded: value >> 24)
                // A block shorter than /8 spans several buckets; file it in each.
                if range.prefix >= 8 {
                    table[bucket, default: []].append(range)
                } else {
                    let span = 1 << (8 - range.prefix)
                    for offset in 0..<span {
                        table[bucket &+ UInt8(truncatingIfNeeded: offset), default: []].append(range)
                    }
                }
            case .v6:
                table[0, default: []].append(range)
            }
        }

        tables[code] = table
        loaded.insert(code)
        return table
    }
}

/// Rule sets loaded from `rulesets/<name>.list`, bundle first then container.
final class RuleSetStore: @unchecked Sendable {
    static let shared = RuleSetStore()

    private var sets: [String: RuleSet] = [:]
    private let lock = NSLock()

    private init() {}

    func ruleSet(named name: String) -> RuleSet {
        lock.lock()
        defer { lock.unlock() }
        if let cached = sets[name] { return cached }

        var text = ""
        let imported = SharedContainer.ruleSetDirectory.appendingPathComponent("\(name).list")
        if let contents = try? String(contentsOf: imported, encoding: .utf8) {
            text = contents
        } else if let url = Bundle.main.url(forResource: name, withExtension: "list"),
                  let contents = try? String(contentsOf: url, encoding: .utf8) {
            text = contents
        }

        let parsed = RuleSet.parse(name: name, text: text)
        sets[name] = parsed
        return parsed
    }

    func importRuleSet(_ text: String, named name: String) throws {
        try FileManager.default.createDirectory(at: SharedContainer.ruleSetDirectory,
                                                withIntermediateDirectories: true)
        let url = SharedContainer.ruleSetDirectory.appendingPathComponent("\(name).list")
        try Data(text.utf8).write(to: url, options: .atomic)
        lock.lock()
        sets[name] = nil
        lock.unlock()
    }
}
