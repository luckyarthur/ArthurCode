import Foundation

/// Pulls the readable part out of a web page.
///
/// A real reader ships a full Readability port; this is the useful 90%: throw
/// away the elements that never contain prose, keep block-level text, and score
/// nothing. It exists to show where the seam is — import is the only layer that
/// knows about HTML, and everything downstream sees one plain string.
enum ArticleExtractor {
    struct Article {
        let title: String
        let text: String
    }

    static func fetch(_ url: URL) async throws -> Article {
        var request = URLRequest(url: url)
        // Some sites serve a JS shell to unknown agents; asking as a browser
        // gets the server-rendered article far more often.
        request.setValue(
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
            forHTTPHeaderField: "User-Agent"
        )
        request.setValue("text/html,application/xhtml+xml", forHTTPHeaderField: "Accept")

        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, !(200 ..< 300).contains(http.statusCode) {
            throw ImportError.http(http.statusCode)
        }
        let html = String(data: data, encoding: .utf8)
            ?? String(data: data, encoding: .isoLatin1)
            ?? ""
        guard !html.isEmpty else { throw ImportError.unreadable }

        let text = extract(from: html)
        guard text.count > 40 else { throw ImportError.noText }
        return Article(title: title(from: html) ?? url.host() ?? "Web page", text: text)
    }

    static func title(from html: String) -> String? {
        guard let range = html.range(of: "<title[^>]*>(.*?)</title>", options: [.regularExpression, .caseInsensitive]) else {
            return nil
        }
        let raw = String(html[range])
            .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        let clean = decodeEntities(raw).trimmingCharacters(in: .whitespacesAndNewlines)
        return clean.isEmpty ? nil : clean
    }

    static func extract(from html: String) -> String {
        var working = html

        // Elements that are never article prose.
        for tag in ["script", "style", "noscript", "svg", "head", "nav", "header", "footer", "form", "aside", "figure", "iframe", "template", "button"] {
            working = working.replacingOccurrences(
                of: "<\(tag)\\b[^>]*>[\\s\\S]*?</\(tag)>",
                with: " ",
                options: [.regularExpression, .caseInsensitive]
            )
        }
        working = working.replacingOccurrences(of: "<!--[\\s\\S]*?-->", with: " ", options: .regularExpression)

        // Block-level boundaries become paragraph breaks before tags are dropped,
        // so sentences from different blocks don't get glued together — which
        // would corrupt the sentence split the whole timeline is built on.
        for tag in ["/p", "/div", "/li", "/h1", "/h2", "/h3", "/h4", "/h5", "/h6", "/tr", "/section", "/article", "br", "br/", "br /"] {
            working = working.replacingOccurrences(
                of: "<\(tag)\\s*>",
                with: "\n\n",
                options: [.regularExpression, .caseInsensitive]
            )
        }
        working = working.replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression)
        return normalise(decodeEntities(working))
    }

    static func decodeEntities(_ text: String) -> String {
        var out = text
        let named = [
            "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"",
            "&apos;": "'", "&#39;": "'", "&rsquo;": "\u{2019}", "&lsquo;": "\u{2018}",
            "&ldquo;": "\u{201C}", "&rdquo;": "\u{201D}", "&mdash;": "—", "&ndash;": "–",
            "&hellip;": "…", "&eacute;": "é", "&egrave;": "è",
        ]
        for (entity, replacement) in named {
            out = out.replacingOccurrences(of: entity, with: replacement, options: .caseInsensitive)
        }
        // Numeric entities.
        while let range = out.range(of: "&#[0-9]+;", options: .regularExpression) {
            let digits = out[range].dropFirst(2).dropLast()
            guard let code = UInt32(digits), let scalar = Unicode.Scalar(code) else {
                out.replaceSubrange(range, with: " ")
                continue
            }
            out.replaceSubrange(range, with: String(Character(scalar)))
        }
        return out
    }

    /// Collapse the whitespace HTML leaves behind, but keep paragraph breaks —
    /// they are what the renderer chunks on.
    static func normalise(_ text: String) -> String {
        var out = text.replacingOccurrences(of: "\r\n", with: "\n")
        out = out.replacingOccurrences(of: "[ \\t\\u{00A0}]+", with: " ", options: .regularExpression)
        // Dropping an inline tag (<a>, <b>, <sup>) leaves a space where there
        // was none, which strands punctuation — "revision , reviewed on 10
        // August ." A synthesiser reads those gaps as pauses, so close them.
        out = out.replacingOccurrences(of: " +([,.;:!?%)\\]}\u{201D}\u{2019}])", with: "$1", options: .regularExpression)
        out = out.replacingOccurrences(of: "([(\\[{\u{201C}\u{2018}]) +", with: "$1", options: .regularExpression)
        out = out.replacingOccurrences(of: " *\n *", with: "\n", options: .regularExpression)
        out = out.replacingOccurrences(of: "\n{3,}", with: "\n\n", options: .regularExpression)
        // Lines too short to be prose are navigation crumbs; drop them.
        let kept = out.components(separatedBy: "\n\n").filter { block in
            let trimmed = block.trimmingCharacters(in: .whitespacesAndNewlines)
            return trimmed.count > 40 || trimmed.contains(". ")
        }
        let result = (kept.isEmpty ? out.components(separatedBy: "\n\n") : kept)
            // Inside a block, a lone newline is HTML source formatting, not a
            // break the author meant. Left in, it splits a sentence across two
            // lines on screen and reads as a pause.
            .map { block in
                block
                    .replacingOccurrences(of: "\n", with: " ")
                    .replacingOccurrences(of: " {2,}", with: " ", options: .regularExpression)
                    .trimmingCharacters(in: .whitespacesAndNewlines)
            }
            .filter { !$0.isEmpty }
            .joined(separator: "\n\n")
        return result.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

enum ImportError: LocalizedError {
    case http(Int)
    case unreadable
    case noText
    case notAPDF

    var errorDescription: String? {
        switch self {
        case .http(let code): "The site returned HTTP \(code)."
        case .unreadable: "That page could not be decoded as text."
        case .noText: "No readable text was found."
        case .notAPDF: "That file could not be opened as a PDF."
        }
    }
}
