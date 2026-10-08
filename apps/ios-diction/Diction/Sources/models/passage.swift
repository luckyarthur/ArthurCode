import Foundation

/// A piece of text, plus what the model worked out about how to read it.
///
/// Note what is *not* stored: the spoken string, and the alignment. Both are
/// derived from `text` + `substitutions` by `AlignmentBuilder`, deterministically
/// and cheaply, so they are computed rather than persisted. Storing a derived
/// artefact means owning the problem of it going stale when the text is edited —
/// and here the text is edited constantly, because that is what the app is for.
struct Passage: Identifiable, Codable, Hashable {
    let id: UUID
    var title: String
    var text: String
    var createdAt: Date

    /// The substitutions the model proposed and that were located in `text`.
    /// Empty means either "not analysed" or "nothing needed changing", and
    /// `normalisedAt` is what distinguishes those two.
    var substitutions: [SpokenForm]

    /// How many proposals were discarded because their `written` text does not
    /// occur in the passage. Kept as a number rather than thrown away, because
    /// it is the app's only visible signal that the model is drifting.
    var rejectedCount: Int

    var normalisedAt: Date?

    init(
        id: UUID = UUID(),
        title: String,
        text: String,
        createdAt: Date = Date(),
        substitutions: [SpokenForm] = [],
        rejectedCount: Int = 0,
        normalisedAt: Date? = nil
    ) {
        self.id = id
        self.title = title
        self.text = text
        self.createdAt = createdAt
        self.substitutions = substitutions
        self.rejectedCount = rejectedCount
        self.normalisedAt = normalisedAt
    }

    var isNormalised: Bool { normalisedAt != nil }

    /// Rebuilt on demand. For passages of a few hundred words this is a handful
    /// of substring searches — cheaper than the bookkeeping that caching it
    /// would require, and impossible to get out of step with the text.
    var alignment: Alignment {
        guard !substitutions.isEmpty else { return .identity(for: text) }
        return AlignmentBuilder.build(original: text, substitutions: substitutions).alignment
    }

    var preview: String {
        String(text.prefix(200)).replacingOccurrences(of: "\n", with: " ")
    }
}
