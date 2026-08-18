import Foundation

/// Where a document's text came from. Import is the only thing that differs
/// between a PDF, a web page and a photograph — past this point everything in
/// the app sees one flat string.
enum DocumentSource: String, Codable {
    case pasted, web, pdf, scan, sample

    var symbol: String {
        switch self {
        case .pasted: "doc.text"
        case .web: "globe"
        case .pdf: "doc.richtext"
        case .scan: "text.viewfinder"
        case .sample: "books.vertical"
        }
    }

    var label: String {
        switch self {
        case .pasted: "Pasted"
        case .web: "Web"
        case .pdf: "PDF"
        case .scan: "Scan"
        case .sample: "Sample"
        }
    }
}

/// One item in the library. `text` is the canonical extracted content; the
/// reading position is stored as a character offset, not a word index, so it
/// survives a change of voice (which changes the word timings but never the
/// text).
struct Document: Identifiable, Codable, Hashable {
    let id: UUID
    var title: String
    var source: DocumentSource
    var origin: String?
    var text: String
    var createdAt: Date
    var characterOffset: Int
    var wordCount: Int
    /// Detected once at import. Optional because detection legitimately fails on
    /// very short or mixed text, in which case the device default is as good a
    /// guess as any.
    var languageCode: String?

    init(
        id: UUID = UUID(),
        title: String,
        source: DocumentSource,
        origin: String? = nil,
        text: String,
        createdAt: Date = Date(),
        characterOffset: Int = 0
    ) {
        self.id = id
        self.title = title
        self.source = source
        self.origin = origin
        self.text = text
        self.createdAt = createdAt
        self.characterOffset = characterOffset
        self.wordCount = Tokenizer.wordCount(of: text)
        self.languageCode = Tokenizer.detectLanguage(of: text)
    }

    /// Fraction read, for the library row. Character offsets approximate this
    /// well enough and cost nothing — the exact figure needs a timeline, which
    /// only exists once the document has been opened and rendered.
    var progress: Double {
        guard !text.isEmpty else { return 0 }
        return min(1, Double(characterOffset) / Double(text.utf16.count))
    }

    /// Reading time at a typical 180 wpm, which is what the library row shows
    /// before any audio has been rendered.
    var estimatedMinutes: Int {
        max(1, Int((Double(wordCount) / 180).rounded()))
    }

    var preview: String {
        text.prefix(220).replacingOccurrences(of: "\n", with: " ")
    }
}
