import Foundation

/// A remote list of nodes. The body is one proxy URI per line, usually base64
/// encoded as a whole — which is the convention every client has settled on.
struct Subscription: Codable, Identifiable, Hashable, Sendable {
    var id = UUID()
    var name: String = ""
    var url: String = ""
    var lastUpdated: Date?
    var lastNodeCount: Int = 0
    var lastError: String?

    var displayName: String { name.isEmpty ? url : name }
}

enum SubscriptionError: LocalizedError {
    case badURL
    case http(Int)
    case empty

    var errorDescription: String? {
        switch self {
        case .badURL: return "That is not a valid URL."
        case .http(let code): return "The server answered \(code)."
        case .empty: return "No nodes could be read from the response."
        }
    }
}

enum SubscriptionFetcher {
    /// Fetches and parses a subscription. Returns the nodes, tagged with the
    /// subscription id so a later refresh knows which ones it owns.
    static func fetch(_ subscription: Subscription) async throws -> [ProxyServer] {
        guard let url = URL(string: subscription.url), url.scheme?.hasPrefix("http") == true else {
            throw SubscriptionError.badURL
        }

        var request = URLRequest(url: url)
        request.timeoutInterval = 20
        request.setValue("Conduit/1.0", forHTTPHeaderField: "User-Agent")

        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            throw SubscriptionError.http(http.statusCode)
        }

        let nodes = parse(body: data, subscriptionID: subscription.id)
        guard !nodes.isEmpty else { throw SubscriptionError.empty }
        return nodes
    }

    /// The body is either plain lines of URIs or the same thing base64'd.
    static func parse(body: Data, subscriptionID: UUID?) -> [ProxyServer] {
        let raw = String(data: body, encoding: .utf8) ?? ""
        let text = ProxyURI.decodeBase64(raw.trimmingCharacters(in: .whitespacesAndNewlines))
            .flatMap { String(data: $0, encoding: .utf8) } ?? raw

        return text.split(whereSeparator: \.isNewline).compactMap { line in
            var server = ProxyURI.parse(String(line).trimmingCharacters(in: .whitespaces))
            server?.subscriptionID = subscriptionID
            return server
        }
    }
}
