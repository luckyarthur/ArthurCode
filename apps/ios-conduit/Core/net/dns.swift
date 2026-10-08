import Foundation

/// Just enough DNS to answer address rules.
///
/// A rule like `GEOIP,CN,DIRECT` cannot be decided from a host name, so the
/// engine has to resolve first — which is exactly what `no-resolve` exists to
/// suppress. Answers are cached for the lifetime of a session so a rule list
/// with several address rules costs one lookup, not several.
final class DNSResolver: @unchecked Sendable {
    static let shared = DNSResolver()

    private var cache: [String: IPAddressValue?] = [:]
    private let lock = NSLock()
    private let queue = DispatchQueue(label: "com.arthurcode.conduit.dns", attributes: .concurrent)

    private init() {}

    func resolve(_ host: String) async -> IPAddressValue? {
        if let literal = IPAddressValue(string: host) { return literal }
        if let cached = cached(host) { return cached }

        let resolved = await withCheckedContinuation { (continuation: CheckedContinuation<IPAddressValue?, Never>) in
            queue.async {
                continuation.resume(returning: DNSResolver.lookup(host))
            }
        }

        store(host, resolved)
        return resolved
    }

    func clearCache() {
        lock.lock()
        defer { lock.unlock() }
        cache.removeAll()
    }

    // The lock is taken in these synchronous helpers, never held across an
    // await — holding one over a suspension point is how an actor-hopping
    // resolver deadlocks itself.
    private func cached(_ host: String) -> IPAddressValue?? {
        lock.lock()
        defer { lock.unlock() }
        return cache[host]
    }

    private func store(_ host: String, _ value: IPAddressValue?) {
        lock.lock()
        defer { lock.unlock() }
        cache[host] = value
    }

    private static func lookup(_ host: String) -> IPAddressValue? {
        var hints = addrinfo(ai_flags: 0, ai_family: AF_UNSPEC, ai_socktype: SOCK_STREAM,
                             ai_protocol: 0, ai_addrlen: 0, ai_canonname: nil, ai_addr: nil, ai_next: nil)
        var result: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host, nil, &hints, &result) == 0, let head = result else { return nil }
        defer { freeaddrinfo(head) }

        var node: UnsafeMutablePointer<addrinfo>? = head
        var fallback: IPAddressValue?
        while let current = node {
            var buffer = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            if getnameinfo(current.pointee.ai_addr, current.pointee.ai_addrlen,
                           &buffer, socklen_t(buffer.count), nil, 0, NI_NUMERICHOST) == 0,
               let text = String(validatingUTF8: buffer),
               let address = IPAddressValue(string: text) {
                if address.isIPv4 { return address } // prefer v4, rule lists are mostly v4
                fallback = fallback ?? address
            }
            node = current.pointee.ai_next
        }
        return fallback
    }
}
