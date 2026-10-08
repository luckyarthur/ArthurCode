import Foundation

/// Import and export of the share-link formats. These are hand-parsed rather
/// than run through `URLComponents`: `ss://` in particular is not a well-formed
/// URL — its userinfo is base64 that regularly contains `/` and `=`.
enum ProxyURI {

    // MARK: - Parse

    static func parse(_ text: String) -> ProxyServer? {
        let uri = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let separator = uri.range(of: "://") else { return nil }
        let scheme = uri[uri.startIndex..<separator.lowerBound].lowercased()
        let body = String(uri[separator.upperBound...])

        switch scheme {
        case "ss": return parseShadowsocks(body)
        case "trojan": return parseTrojan(body)
        case "vmess": return parseVMess(body)
        case "vless": return parseVLESS(body)
        case "socks", "socks5": return parseSocksOrHTTP(body, proto: .socks5)
        case "http", "https": return parseSocksOrHTTP(body, proto: .http, tls: scheme == "https")
        default: return nil
        }
    }

    /// Parses many lines at once — a paste of a whole node list.
    static func parseAll(_ text: String) -> [ProxyServer] {
        text.split(whereSeparator: \.isNewline).compactMap { parse(String($0)) }
    }

    // MARK: ss://

    private static func parseShadowsocks(_ body: String) -> ProxyServer? {
        let (payload, fragment) = splitFragment(body)
        var server = ProxyServer(proto: .shadowsocks)
        server.name = fragment

        // SIP002: base64(method:password)@host:port[?plugin]
        if let at = payload.lastIndex(of: "@") {
            let userInfo = String(payload[payload.startIndex..<at])
            var hostPart = String(payload[payload.index(after: at)...])
            if let query = hostPart.firstIndex(of: "?") { hostPart = String(hostPart[hostPart.startIndex..<query]) }
            guard let (host, port) = splitHostPort(hostPart) else { return nil }

            let credentials = decodeBase64(userInfo).flatMap { String(data: $0, encoding: .utf8) }
                ?? userInfo.removingPercentEncoding ?? userInfo
            guard let colon = credentials.firstIndex(of: ":") else { return nil }
            guard let cipher = ShadowsocksCipher(rawValue: String(credentials[credentials.startIndex..<colon]).lowercased())
            else { return nil }

            server.cipher = cipher
            server.password = String(credentials[credentials.index(after: colon)...])
            server.host = host
            server.port = port
            return server
        }

        // Legacy: base64(method:password@host:port)
        guard let decoded = decodeBase64(payload).flatMap({ String(data: $0, encoding: .utf8) }),
              let at = decoded.lastIndex(of: "@"),
              let (host, port) = splitHostPort(String(decoded[decoded.index(after: at)...]))
        else { return nil }

        let credentials = String(decoded[decoded.startIndex..<at])
        guard let colon = credentials.firstIndex(of: ":"),
              let cipher = ShadowsocksCipher(rawValue: String(credentials[credentials.startIndex..<colon]).lowercased())
        else { return nil }

        server.cipher = cipher
        server.password = String(credentials[credentials.index(after: colon)...])
        server.host = host
        server.port = port
        return server
    }

    // MARK: trojan:// and vless://

    private static func parseTrojan(_ body: String) -> ProxyServer? {
        guard var server = parseUserAtHost(body, proto: .trojan) else { return nil }
        server.tls = true // trojan is TLS by definition
        return server
    }

    private static func parseVLESS(_ body: String) -> ProxyServer? {
        guard var server = parseUserAtHost(body, proto: .vless) else { return nil }
        server.uuid = server.password
        server.password = ""
        return server
    }

    /// `credential@host:port?query#name`, shared by trojan, vless, socks and http.
    private static func parseUserAtHost(_ body: String, proto: ProxyProtocol) -> ProxyServer? {
        let (payload, fragment) = splitFragment(body)
        let (main, query) = splitQuery(payload)
        guard let at = main.lastIndex(of: "@"),
              let (host, port) = splitHostPort(String(main[main.index(after: at)...]))
        else { return nil }

        var server = ProxyServer(proto: proto)
        server.name = fragment
        server.host = host
        server.port = port

        let credential = String(main[main.startIndex..<at]).removingPercentEncoding
            ?? String(main[main.startIndex..<at])
        if let colon = credential.firstIndex(of: ":"), proto.usesUsername {
            server.username = String(credential[credential.startIndex..<colon])
            server.password = String(credential[credential.index(after: colon)...])
        } else {
            server.password = credential
        }

        apply(query: query, to: &server)
        return server
    }

    private static func parseSocksOrHTTP(_ body: String, proto: ProxyProtocol, tls: Bool = false) -> ProxyServer? {
        let (payload, fragment) = splitFragment(body)
        var server: ProxyServer

        if payload.contains("@") {
            guard let parsed = parseUserAtHost(body, proto: proto) else { return nil }
            server = parsed
        } else {
            // socks://base64(user:pass@host:port) — the other convention.
            let decoded = decodeBase64(splitQuery(payload).0).flatMap { String(data: $0, encoding: .utf8) }
            if let decoded, decoded.contains("@") {
                guard let parsed = parseUserAtHost(decoded, proto: proto) else { return nil }
                server = parsed
            } else {
                guard let (host, port) = splitHostPort(splitQuery(payload).0) else { return nil }
                server = ProxyServer(proto: proto, host: host, port: port)
            }
            server.name = fragment
        }

        if tls { server.tls = true }
        return server
    }

    // MARK: vmess://

    private static func parseVMess(_ body: String) -> ProxyServer? {
        guard let data = decodeBase64(splitFragment(body).0),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return nil }

        func string(_ key: String) -> String {
            if let value = json[key] as? String { return value }
            if let value = json[key] as? Int { return String(value) }
            return ""
        }

        guard let port = UInt16(string("port")) else { return nil }
        var server = ProxyServer(proto: .vmess)
        server.name = string("ps")
        server.host = string("add")
        server.port = port
        server.uuid = string("id")
        server.sni = string("sni").isEmpty ? string("host") : string("sni")
        let tls = string("tls").lowercased()
        server.tls = tls == "tls" || tls == "true" || tls == "1"
        return server
    }

    // MARK: - Export

    static func string(for server: ProxyServer) -> String {
        let fragment = server.name.isEmpty ? "" : "#" + percentEncode(server.name)
        switch server.proto {
        case .shadowsocks:
            let userInfo = base64URL("\(server.cipher.rawValue):\(server.password)")
            return "ss://\(userInfo)@\(hostPort(server))\(fragment)"
        case .trojan:
            var query: [String] = []
            if !server.sni.isEmpty { query.append("sni=" + percentEncode(server.sni)) }
            if server.skipCertVerify { query.append("allowInsecure=1") }
            let suffix = query.isEmpty ? "" : "?" + query.joined(separator: "&")
            return "trojan://\(percentEncode(server.password))@\(hostPort(server))\(suffix)\(fragment)"
        case .vless:
            var query = ["encryption=none"]
            if server.tls { query.append("security=tls") }
            if !server.sni.isEmpty { query.append("sni=" + percentEncode(server.sni)) }
            return "vless://\(server.uuid)@\(hostPort(server))?\(query.joined(separator: "&"))\(fragment)"
        case .vmess:
            let json: [String: Any] = [
                "v": "2", "ps": server.name, "add": server.host, "port": String(server.port),
                "id": server.uuid, "aid": "0", "net": "tcp", "type": "none",
                "host": server.sni, "path": "", "tls": server.tls ? "tls" : "",
            ]
            let data = (try? JSONSerialization.data(withJSONObject: json)) ?? Data()
            return "vmess://" + data.base64EncodedString()
        case .socks5, .http:
            let scheme = server.proto == .socks5 ? "socks5" : (server.tls ? "https" : "http")
            var credential = ""
            if !server.username.isEmpty {
                credential = percentEncode(server.username) + ":" + percentEncode(server.password) + "@"
            }
            return "\(scheme)://\(credential)\(hostPort(server))\(fragment)"
        }
    }

    // MARK: - Helpers

    /// Base64 that tolerates the URL-safe alphabet and missing padding, which
    /// share links use inconsistently.
    static func decodeBase64(_ text: String) -> Data? {
        var value = text.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
            .replacingOccurrences(of: "\n", with: "")
            .replacingOccurrences(of: "\r", with: "")
        let remainder = value.count % 4
        if remainder > 0 { value += String(repeating: "=", count: 4 - remainder) }
        return Data(base64Encoded: value)
    }

    private static func base64URL(_ text: String) -> String {
        Data(text.utf8).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func hostPort(_ server: ProxyServer) -> String {
        server.host.contains(":") ? "[\(server.host)]:\(server.port)" : "\(server.host):\(server.port)"
    }

    private static func percentEncode(_ text: String) -> String {
        text.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? text
    }

    private static func splitFragment(_ text: String) -> (String, String) {
        guard let hash = text.firstIndex(of: "#") else { return (text, "") }
        let name = String(text[text.index(after: hash)...])
        return (String(text[text.startIndex..<hash]), name.removingPercentEncoding ?? name)
    }

    private static func splitQuery(_ text: String) -> (String, [String: String]) {
        guard let mark = text.firstIndex(of: "?") else { return (text, [:]) }
        var query: [String: String] = [:]
        for pair in text[text.index(after: mark)...].split(separator: "&") {
            let parts = pair.split(separator: "=", maxSplits: 1)
            guard parts.count == 2 else { continue }
            let value = String(parts[1])
            query[String(parts[0]).lowercased()] = value.removingPercentEncoding ?? value
        }
        return (String(text[text.startIndex..<mark]), query)
    }

    /// `host:port`, with `[::1]:443` handled.
    private static func splitHostPort(_ text: String) -> (String, UInt16)? {
        if text.hasPrefix("["), let close = text.firstIndex(of: "]") {
            let host = String(text[text.index(after: text.startIndex)..<close])
            let rest = text[text.index(after: close)...]
            guard rest.hasPrefix(":"), let port = UInt16(rest.dropFirst()) else { return nil }
            return (host, port)
        }
        guard let colon = text.lastIndex(of: ":"),
              let port = UInt16(text[text.index(after: colon)...])
        else { return nil }
        let host = String(text[text.startIndex..<colon])
        return host.isEmpty ? nil : (host, port)
    }

    private static func apply(query: [String: String], to server: inout ProxyServer) {
        if let sni = query["sni"] ?? query["peer"] ?? query["host"] { server.sni = sni }
        if let security = query["security"] { server.tls = security.lowercased() != "none" }
        if let insecure = query["allowinsecure"] ?? query["skip-cert-verify"] {
            server.skipCertVerify = insecure == "1" || insecure.lowercased() == "true"
        }
    }
}
