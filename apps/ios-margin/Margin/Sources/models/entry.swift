import Foundation

/// One journal entry. `text` is what the user typed and is never rewritten by
/// the app — the model's output lives in `analysis` and `reflection`, both
/// optional, because an entry written on a device without Apple Intelligence is
/// a complete entry and must not look like a broken one.
struct Entry: Identifiable, Codable, Hashable {
    let id: UUID
    var text: String
    var createdAt: Date
    /// Structured metadata extracted by the model. Nil means "not analysed yet",
    /// which is the normal state for a few seconds after saving and the
    /// permanent state when the model is unavailable.
    var analysis: EntryAnalysis?
    /// Prose the model wrote back. Stored so it survives a launch, and stored
    /// separately from `text` so it can be deleted without touching the entry.
    var reflection: String?
    /// The identifier of the conversation about this entry, if the user opened
    /// one. The transcript itself lives in `TranscriptStore`, not here — it can
    /// run to thousands of tokens and would bloat every library load.
    var conversationID: UUID?

    init(
        id: UUID = UUID(),
        text: String,
        createdAt: Date = Date(),
        analysis: EntryAnalysis? = nil,
        reflection: String? = nil,
        conversationID: UUID? = nil
    ) {
        self.id = id
        self.text = text
        self.createdAt = createdAt
        self.analysis = analysis
        self.reflection = reflection
        self.conversationID = conversationID
    }

    var wordCount: Int {
        text.split(whereSeparator: \.isWhitespace).count
    }

    var preview: String {
        String(text.prefix(220)).replacingOccurrences(of: "\n", with: " ")
    }

    /// The title shown in the library. The model writes one during analysis;
    /// until then the first line has to do, because a library of "Untitled" is
    /// unusable and waiting on the model to render a row is worse.
    var displayTitle: String {
        if let title = analysis?.title, !title.isEmpty { return title }
        let firstLine = text.split(separator: "\n").first.map(String.init) ?? ""
        return firstLine.isEmpty ? "Untitled" : String(firstLine.prefix(60))
    }
}
