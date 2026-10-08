import Foundation

// MARK: - Protocols

enum ProxyProtocol: String, Codable, CaseIterable, Identifiable, Sendable {
    case shadowsocks
    case trojan
    case vmess
    case vless
    case socks5
    case http

    var id: String { rawValue }

    var label: String {
        switch self {
        case .shadowsocks: return "Shadowsocks"
        case .trojan: return "Trojan"
        case .vmess: return "VMess"
        case .vless: return "VLESS"
        case .socks5: return "SOCKS5"
        case .http: return "HTTP"
        }
    }

    /// Whether `OutboundFactory` can actually dial this protocol. VMess and VLESS
    /// are parsed and stored so a subscription survives a round trip, but their
    /// request headers need AES-CFB, which CryptoKit does not expose.
    var canDial: Bool {
        switch self {
        case .shadowsocks, .trojan, .socks5, .http: return true
        case .vmess, .vless: return false
        }
    }

    /// Fields the editor should show for this protocol.
    var usesCipher: Bool { self == .shadowsocks }
    var usesUUID: Bool { self == .vmess || self == .vless }
    var usesUsername: Bool { self == .socks5 || self == .http }
}

enum ShadowsocksCipher: String, Codable, CaseIterable, Identifiable, Sendable {
    case aes128gcm = "aes-128-gcm"
    case aes256gcm = "aes-256-gcm"
    case chacha20poly1305 = "chacha20-ietf-poly1305"

    var id: String { rawValue }

    /// Key and salt are the same length for every AEAD cipher Shadowsocks defines.
    var keySize: Int {
        switch self {
        case .aes128gcm: return 16
        case .aes256gcm, .chacha20poly1305: return 32
        }
    }

    static let tagSize = 16
}

// MARK: - Servers

/// One outbound node. Fields not relevant to the chosen protocol are simply left
/// empty — a flat struct keeps the profile a plain JSON document, which is what
/// the extension has to read it as.
struct ProxyServer: Codable, Identifiable, Hashable, Sendable {
    var id = UUID()
    var name: String = ""
    var proto: ProxyProtocol = .shadowsocks
    var host: String = ""
    var port: UInt16 = 443

    var password: String = ""
    var username: String = ""
    var cipher: ShadowsocksCipher = .aes256gcm
    var uuid: String = ""

    var tls: Bool = false
    var sni: String = ""
    var skipCertVerify: Bool = false

    /// Set when the node came from a subscription, so a refresh can replace it.
    var subscriptionID: UUID?

    var displayName: String { name.isEmpty ? "\(host):\(port)" : name }

    /// The host name to validate the certificate against.
    var tlsServerName: String { sni.isEmpty ? host : sni }
}

// MARK: - Policies

/// What a rule resolves to. Groups add a level of indirection so switching node
/// never means rewriting rules.
enum Policy: Hashable, Codable, Sendable {
    case direct
    case reject
    case proxy(UUID)
    case group(UUID)

    var token: String {
        switch self {
        case .direct: return "DIRECT"
        case .reject: return "REJECT"
        case .proxy(let id): return "PROXY:\(id.uuidString)"
        case .group(let id): return "GROUP:\(id.uuidString)"
        }
    }

    init?(token: String) {
        switch token {
        case "DIRECT": self = .direct
        case "REJECT": self = .reject
        default:
            let parts = token.split(separator: ":", maxSplits: 1).map(String.init)
            guard parts.count == 2, let id = UUID(uuidString: parts[1]) else { return nil }
            switch parts[0] {
            case "PROXY": self = .proxy(id)
            case "GROUP": self = .group(id)
            default: return nil
            }
        }
    }
}

// MARK: - Groups

struct ProxyGroup: Codable, Identifiable, Hashable, Sendable {
    enum Kind: String, Codable, CaseIterable, Identifiable, Sendable {
        case select
        case urlTest = "url-test"
        case fallback

        var id: String { rawValue }

        var label: String {
            switch self {
            case .select: return "Select"
            case .urlTest: return "URL test"
            case .fallback: return "Fallback"
            }
        }

        var explanation: String {
            switch self {
            case .select: return "You pick the member."
            case .urlTest: return "The member with the lowest measured latency wins."
            case .fallback: return "The first member that answered its last probe wins."
            }
        }
    }

    var id = UUID()
    var name: String = "Group"
    var kind: Kind = .select
    var members: [Policy] = []
    /// For `.select`: which member is active, by `Policy.token`.
    var selectedToken: String?

    var selected: Policy? {
        get { selectedToken.flatMap(Policy.init(token:)) }
        set { selectedToken = newValue?.token }
    }
}
