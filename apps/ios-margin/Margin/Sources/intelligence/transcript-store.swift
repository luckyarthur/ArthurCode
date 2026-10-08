import Foundation
import FoundationModels

/// Persists `Transcript`s so a conversation survives a relaunch.
///
/// A `LanguageModelSession` is in-memory and dies with the process. The
/// transcript is the durable half — instructions, prompts, responses, tool
/// calls and tool outputs, in order — and `LanguageModelSession(transcript:)`
/// rebuilds a live session from one. So "resume the conversation" is not a
/// feature you implement, it is a file you remember to write.
///
/// Stored apart from `Entry` on purpose. A transcript grows to thousands of
/// tokens; folding it into the entry JSON would mean the library screen decodes
/// every conversation the user has ever had in order to draw a list of titles.
final class TranscriptStore {
    static let shared = TranscriptStore()

    private let directory: URL
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(directory: URL? = nil) {
        self.directory = directory ?? Self.defaultDirectory()
        try? FileManager.default.createDirectory(at: self.directory, withIntermediateDirectories: true)
    }

    private static func defaultDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Conversations", isDirectory: true)
    }

    private func url(for id: UUID) -> URL {
        directory.appendingPathComponent("\(id.uuidString).json")
    }

    func save(_ transcript: Transcript, id: UUID) {
        guard let data = try? encoder.encode(transcript) else { return }
        try? data.write(to: url(for: id), options: .atomic)
    }

    /// Returns nil rather than throwing on a decode failure, and that is the
    /// right call here: a transcript encoded by an older OS may not decode after
    /// an update, and the correct response is a fresh conversation, not a
    /// crash or an error the user cannot act on.
    func load(_ id: UUID) -> Transcript? {
        guard let data = try? Data(contentsOf: url(for: id)) else { return nil }
        return try? decoder.decode(Transcript.self, from: data)
    }

    func delete(_ id: UUID) {
        try? FileManager.default.removeItem(at: url(for: id))
    }

    /// What the conversation screen renders. `Transcript.Entry` has a case per
    /// kind of turn, and an app that only draws `.prompt` and `.response` throws
    /// away the two most interesting ones — `.toolCalls` and `.toolOutput` are
    /// how you show the user that the model went and read their old entries.
    static func displayTurns(in transcript: Transcript) -> [DisplayTurn] {
        transcript.compactMap { entry in
            switch entry {
            case .prompt(let prompt):
                return DisplayTurn(kind: .user, text: prompt.segments.textual)
            case .response(let response):
                return DisplayTurn(kind: .model, text: response.segments.textual)
            case .toolCalls(let calls):
                let names = calls.map(\.toolName).joined(separator: ", ")
                return DisplayTurn(kind: .toolUse, text: "Searched past entries (\(names))")
            case .instructions, .toolOutput:
                // Instructions are yours and the user has already agreed to
                // them by installing the app; tool output is raw retrieved text
                // and showing it verbatim would put four old entries in the
                // middle of the conversation.
                return nil
            @unknown default:
                return nil
            }
        }
    }

    struct DisplayTurn: Identifiable, Hashable {
        enum Kind { case user, model, toolUse }
        let id = UUID()
        let kind: Kind
        let text: String
    }
}

private extension Array where Element == Transcript.Segment {
    /// Flattens a turn's segments to text. A segment can carry structured
    /// content as well as text, which is what `.structure` is — for this app's
    /// purposes only the prose matters.
    var textual: String {
        compactMap { segment in
            if case .text(let text) = segment { return text.content }
            return nil
        }
        .joined(separator: "\n")
    }
}
