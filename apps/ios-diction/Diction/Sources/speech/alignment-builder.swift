import Foundation

/// Turns the model's proposed substitutions into an `Alignment`.
///
/// **This is where the arithmetic lives, and it lives here precisely because it
/// must not live in the model.** The model is asked what should be read
/// differently and how; it is never asked *where*, because character offsets are
/// arithmetic and arithmetic is what a 3B model is worst at. Every position in
/// the result is found by searching the user's own text, so a substitution is
/// either located exactly or discarded.
enum AlignmentBuilder {

    struct Result {
        let alignment: Alignment
        /// Substitutions that were located and applied.
        let applied: [SpokenForm]
        /// Substitutions whose `written` text does not occur in the passage at
        /// all. The model invented them, and dropping them is a free
        /// hallucination filter — mechanically checkable, no judgement needed.
        /// Surfaced rather than swallowed, because a rising count here means the
        /// prompt or the chunking has gone wrong.
        let unmatched: [SpokenForm]
    }

    static func build(original: String, substitutions: [SpokenForm]) -> Result {
        let text = original as NSString

        struct Claim {
            let range: NSRange
            let spoken: String
        }

        var claims: [Claim] = []
        var applied: [SpokenForm] = []
        var unmatched: [SpokenForm] = []

        // Longest `written` first. Without this, a model that returns both
        // "St. Louis" → "Saint Louis" and "St." → "Street" would let the short
        // one claim the "St." inside "St. Louis" and produce "Street Louis".
        // Sorting by length and refusing overlaps makes the specific rule win,
        // which is what the model meant by sending both.
        let ordered = substitutions
            .enumerated()
            .sorted { ($0.element.written as NSString).length > ($1.element.written as NSString).length }

        for (_, form) in ordered {
            let needle = form.written
            guard !needle.isEmpty else {
                unmatched.append(form)
                continue
            }

            var occurred = false
            var searchFrom = 0

            while searchFrom < text.length {
                let remaining = NSRange(location: searchFrom, length: text.length - searchFrom)
                let found = text.range(of: needle, options: [.literal], range: remaining)
                guard found.location != NSNotFound else { break }

                // The needle is in the passage even if a longer substitution has
                // already claimed this spot, so `occurred` is set either way.
                // "Not applied" and "not present" are different failures and
                // only the second one is the model's fault.
                occurred = true
                searchFrom = found.location + max(found.length, 1)

                let overlapsExisting = claims.contains { NSIntersectionRange($0.range, found).length > 0 }
                if !overlapsExisting {
                    claims.append(Claim(range: found, spoken: form.spoken))
                }
            }

            if occurred {
                applied.append(form)
            } else {
                unmatched.append(form)
            }
        }

        claims.sort { $0.range.location < $1.range.location }

        var spans: [AlignmentSpan] = []
        var spokenPieces: [String] = []
        var spokenLength = 0
        var cursor = 0

        func append(_ piece: String, original: Range<Int>, isSubstitution: Bool) {
            let length = (piece as NSString).length
            spokenPieces.append(piece)
            spans.append(
                AlignmentSpan(
                    spoken: spokenLength..<(spokenLength + length),
                    original: original,
                    isSubstitution: isSubstitution
                )
            )
            spokenLength += length
        }

        for claim in claims {
            if claim.range.location > cursor {
                let gap = NSRange(location: cursor, length: claim.range.location - cursor)
                append(text.substring(with: gap), original: cursor..<claim.range.location, isSubstitution: false)
            }
            append(
                claim.spoken,
                original: claim.range.location..<NSMaxRange(claim.range),
                isSubstitution: true
            )
            cursor = NSMaxRange(claim.range)
        }

        if cursor < text.length {
            let tail = NSRange(location: cursor, length: text.length - cursor)
            append(text.substring(with: tail), original: cursor..<text.length, isSubstitution: false)
        }

        return Result(
            alignment: Alignment(
                original: original,
                spoken: spokenPieces.joined(),
                spans: spans
            ),
            applied: applied,
            unmatched: unmatched
        )
    }
}
