import Foundation
import FoundationModels

/// How the entry felt. A `@Generable` enum becomes a closed choice in the
/// schema, so the model cannot answer "bittersweet-ish" or "7/10" — it picks a
/// case or the decode fails. That is worth far more than a prompt sentence
/// asking nicely for one of six words.
///
/// The cases are deliberately coarse. A twelve-case mood enum reads as more
/// precise and is not: a 3B model will not reliably separate "wistful" from
/// "melancholy", and every extra case is another way for two similar entries to
/// land in different buckets.
@Generable
enum Mood: String, Codable, Hashable, CaseIterable {
    case grim
    case low
    case flat
    case steady
    case bright
    case elated

    var symbol: String {
        switch self {
        case .grim: "cloud.bolt"
        case .low: "cloud.rain"
        case .flat: "cloud"
        case .steady: "cloud.sun"
        case .bright: "sun.max"
        case .elated: "sparkles"
        }
    }
}

/// What the model pulls out of an entry.
///
/// **Property order is generation order.** The model fills these fields one
/// after another in declaration order, and every field is written with the
/// earlier ones already in front of it. So the cheap observational work goes
/// first and the judgements go last: by the time it commits to a `mood` it has
/// already written down the themes, and by the time it writes `openQuestion` it
/// has the whole picture. Move `mood` to the top and the quality drops
/// measurably — it is then guessing from the raw entry alone.
///
/// This ordering costs the UI something: `title` arrives late, so the library
/// row cannot show it while streaming. That is why `Entry.displayTitle` falls
/// back to the entry's first line. The schema is ordered for accuracy and the UI
/// works around it, not the other way round.
@Generable(description: "Structured observations about a single journal entry, drawn only from what the entry actually says.")
struct EntryAnalysis: Codable, Hashable {
    @Guide(description: "The two to four ideas the entry is actually about. Concrete nouns from the entry, not abstractions like 'life' or 'feelings'.", .minimumCount(2), .maximumCount(4))
    var themes: [String]

    @Guide(description: "Names of people mentioned. Empty if the entry names nobody. Never invent a name or substitute a relationship word like 'my sister'.", .maximumCount(6))
    var people: [String]

    @Guide(description: "Places mentioned by name. Empty if none are named.", .maximumCount(4))
    var places: [String]

    @Guide(description: "The overall feeling of the entry.")
    var mood: Mood

    @Guide(description: "How strongly that mood comes through, from 1 (barely present) to 5 (dominates the entry).", .range(1...5))
    var intensity: Int

    @Guide(description: "A short title in the writer's own words, six words at most. No colons, no clever wordplay.")
    var title: String

    /// Optional on purpose. An optional property is one the model is allowed to
    /// skip, and skipping is the correct answer for a shopping list. Make it
    /// non-optional and you get a question invented to fill the slot — which in
    /// a journal is worse than silence.
    @Guide(description: "One question worth sitting with, only if the entry genuinely raises one. Omit it entirely otherwise.")
    var openQuestion: String?
}

/// A compressed stand-in for a conversation that has outgrown the context
/// window. When a session hits `exceededContextWindowSize` the recovery is to
/// summarise what has been said and start a new session seeded with the
/// summary — so the summary itself is generated, and therefore needs a schema.
///
/// Keep it small. This whole struct is re-sent on every turn of the new session,
/// so every token spent here is a token the conversation cannot use.
@Generable(description: "A compressed record of a conversation so far, small enough to seed a fresh session.")
struct ConversationDigest: Codable, Hashable {
    @Guide(description: "What the person has said about themselves and their situation, in at most three sentences.", .maximumCount(3))
    var establishedFacts: [String]

    @Guide(description: "What the conversation was in the middle of discussing, in one sentence.")
    var openThread: String
}
