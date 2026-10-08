import Foundation
import FoundationModels

/// Lets the model look through the journal it is not otherwise allowed to see.
///
/// This is retrieval-augmented generation with no server and no vector
/// database: the corpus is a few hundred JSON files in Application Support, the
/// index is a keyword scan, and the model decides when to consult it. What
/// makes it work is not the retrieval quality — it is that the model can ask a
/// second question after reading the first answer, inside the same `respond`
/// call, without the app orchestrating any of it.
struct EntrySearchTool: Tool {
    /// The name the model calls. Stable, because it appears in the transcript,
    /// and renaming it invalidates any transcript you persisted.
    let name = "searchPastEntries"

    /// **This string is a prompt.** It is the only thing the model reads when
    /// deciding whether to call the tool, so it has to say what the tool is for
    /// and, more importantly, when *not* to reach for it. Description quality is
    /// the single biggest lever on tool-calling behaviour — much larger than
    /// anything you can put in the instructions.
    let description = """
        Search the writer's earlier journal entries for ones that touch on given \
        keywords. Use it when today's entry seems to echo something before — a \
        recurring worry, a person who keeps appearing, a decision revisited. Do \
        not use it for general questions, and do not use it more than twice.
        """

    /// Arguments are `@Generable` like any other schema, and the same rules
    /// apply: the guides here are what stop the model passing the entire entry
    /// as one "keyword".
    @Generable
    struct Arguments {
        @Guide(description: "One to four single words or short phrases to look for. Use the writer's own words from the entry, not synonyms.", .minimumCount(1), .maximumCount(4))
        var keywords: [String]

        @Guide(description: "How far back to look, in days. Use 400 unless the entry points at a specific period.", .range(1...3650))
        var withinDays: Int
    }

    /// A snapshot of the journal taken when the session was built, not a live
    /// reference to the store.
    ///
    /// Tools are called from whatever context the session is running on, so
    /// handing one an `@Observable @MainActor` store means either hopping actors
    /// mid-generation or making the store `Sendable` for the benefit of a
    /// keyword scan. A snapshot sidesteps both, and the semantics are better:
    /// the model sees the journal as it was when the conversation opened, so an
    /// entry saved mid-conversation cannot change an answer already given.
    let corpus: [Entry]

    func call(arguments: Arguments) async throws -> String {
        let cutoff = Date().addingTimeInterval(-Double(arguments.withinDays) * 86_400)
        let terms = arguments.keywords
            .map { $0.lowercased().trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { $0.count > 2 }

        guard !terms.isEmpty else {
            // Not a thrown error. A throw from `call` aborts the whole turn and
            // the user gets nothing; a sentence gives the model something to
            // work with and it will usually recover by asking differently or by
            // answering without the tool.
            return "No usable keywords were given, so no search was run."
        }

        let hits = corpus
            .filter { $0.createdAt >= cutoff }
            .map { (entry: $0, score: Self.score($0, terms: terms)) }
            .filter { $0.score > 0 }
            .sorted { $0.score > $1.score }
            .prefix(Self.maximumHits)

        guard !hits.isEmpty else {
            return "No earlier entries mention \(terms.joined(separator: ", "))."
        }

        // **Tool output is charged to the context window.** It is re-sent with
        // every subsequent turn of the conversation, so an unbounded return
        // value does not cost you once, it costs you for the rest of the
        // session. Three entries at ~300 characters is roughly 250 tokens of a
        // 4,096-token budget, which is already a lot to spend on retrieval.
        return hits
            .map { hit in
                """
                [\(Self.dateFormatter.string(from: hit.entry.createdAt))] \
                \(String(hit.entry.text.prefix(Self.maximumCharactersPerHit)))
                """
            }
            .joined(separator: "\n\n")
    }

    private static let maximumHits = 3
    private static let maximumCharactersPerHit = 300

    /// Keyword overlap, weighted so an entry matching two distinct terms beats
    /// one matching the same term twice. Crude, and sufficient: the model is
    /// doing the actual comprehension, and this only has to put a plausible
    /// handful in front of it.
    private static func score(_ entry: Entry, terms: [String]) -> Int {
        let haystack = entry.text.lowercased()
        return terms.reduce(0) { total, term in
            guard haystack.contains(term) else { return total }
            return total + 10 + min(haystack.components(separatedBy: term).count - 1, 3)
        }
    }

    private static let dateFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "d MMM yyyy"
        return formatter
    }()
}
