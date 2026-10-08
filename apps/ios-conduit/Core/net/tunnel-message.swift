import Foundation

/// The app↔extension protocol.
///
/// `sendProviderMessage` moves opaque `Data` and answers with opaque `Data`, so
/// both sides agree on these two types and encode them as JSON. It is
/// request/response only — the extension cannot push, which is why the Home
/// screen polls while it is visible.
enum TunnelRequest: Codable, Sendable {
    case status
    case reloadProfile
    case clearLog
    case recentConnections(limit: Int)
}

struct TunnelStatus: Codable, Sendable {
    var uploaded: Int64 = 0
    var downloaded: Int64 = 0
    var activeConnections: Int = 0
    var socksPort: Int = 0
    var httpPort: Int = 0
    var currentPolicy: String = ""
    var lastError: String?
}

struct TunnelConnectionSummary: Codable, Sendable {
    var target: String
    var policy: String
    var reason: String
    var uploaded: Int64
    var downloaded: Int64
    var status: String
}

enum TunnelResponse: Codable, Sendable {
    case status(TunnelStatus)
    case connections([TunnelConnectionSummary])
    case ok
}

extension TunnelRequest {
    var encoded: Data { (try? JSONEncoder().encode(self)) ?? Data() }
    static func decode(_ data: Data) -> TunnelRequest? { try? JSONDecoder().decode(TunnelRequest.self, from: data) }
}

extension TunnelResponse {
    var encoded: Data { (try? JSONEncoder().encode(self)) ?? Data() }
    static func decode(_ data: Data) -> TunnelResponse? { try? JSONDecoder().decode(TunnelResponse.self, from: data) }
}
