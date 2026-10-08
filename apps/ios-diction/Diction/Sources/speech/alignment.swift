import Foundation

/// One contiguous correspondence between the text the user wrote and the text
/// the synthesiser is actually reading.
///
/// Offsets are UTF-16, because that is what `AVSpeechSynthesizer` hands back in
/// `willSpeakRangeOfSpeechString` and what `NSString` indexes. Using
/// `String.Index` here would mean converting on every delegate callback, several
/// times a second, for no benefit.
struct AlignmentSpan: Equatable {
    let spoken: Range<Int>
    let original: Range<Int>
    /// True when this span is text the model replaced. Unchanged runs map
    /// character-for-character; substitutions map whole-to-whole.
    let isSubstitution: Bool
}

/// The map between what is written and what is said.
///
/// The synthesiser reads `spoken`; the user is looking at `original`. Every mark
/// that comes back indexes `spoken`, and every highlight the UI draws has to
/// index `original`. This type is the only thing that knows both, and it exists
/// so that **nothing above `Speaker` ever learns the text was rewritten.**
///
/// That is the same discipline as Aloud storing a reading position as a
/// character offset rather than a word index: the representation that survives
/// is the one tied to the user's text, not to one particular rendering of it.
struct Alignment: Equatable {
    let original: String
    let spoken: String
    let spans: [AlignmentSpan]

    /// No substitutions — the two strings are the same and every offset is
    /// itself. This is what an unanalysed passage uses, and it means the
    /// playback path has no "has it been normalised yet" branch anywhere.
    static func identity(for text: String) -> Alignment {
        let length = (text as NSString).length
        return Alignment(
            original: text,
            spoken: text,
            spans: length == 0
                ? []
                : [AlignmentSpan(spoken: 0..<length, original: 0..<length, isSubstitution: false)]
        )
    }

    var substitutionCount: Int {
        spans.reduce(0) { $0 + ($1.isSubstitution ? 1 : 0) }
    }

    var isIdentity: Bool { substitutionCount == 0 }

    /// Maps a range in the spoken text back to the range in the user's text that
    /// should light up.
    ///
    /// Inside an unchanged run the mapping is exact — a word is a word. Inside a
    /// substitution it widens to the whole original token, so a mark landing on
    /// "hundred" while the voice reads "fourteen hundred dollars" highlights
    /// `$1,400` entire. That is the correct behaviour rather than a compromise:
    /// there is no sub-token correspondence to be had, and highlighting a
    /// fraction of `$1,400` would be a lie about which part is being read.
    ///
    /// A range crossing a boundary returns the union, which is why the result is
    /// built from a running min/max rather than from the first hit.
    func originalRange(forSpoken query: Range<Int>) -> Range<Int>? {
        // AVFoundation does not emit empty ranges, but a caller doing arithmetic
        // might. Probe one character wide so an empty query still resolves to
        // the span it sits in rather than to nothing.
        let probe = query.isEmpty ? query.lowerBound..<(query.lowerBound + 1) : query

        var lower: Int?
        var upper: Int?

        for span in spans where span.spoken.overlaps(probe) {
            let mapped: Range<Int>
            if span.isSubstitution {
                mapped = span.original
            } else {
                let delta = span.original.lowerBound - span.spoken.lowerBound
                let low = max(probe.lowerBound, span.spoken.lowerBound) + delta
                let high = min(probe.upperBound, span.spoken.upperBound) + delta
                mapped = low..<max(low, high)
            }
            lower = min(lower ?? mapped.lowerBound, mapped.lowerBound)
            upper = max(upper ?? mapped.upperBound, mapped.upperBound)
        }

        guard let lower, let upper else { return nil }
        return lower..<upper
    }

    /// The form the `AVSpeechSynthesizerDelegate` actually needs.
    func originalNSRange(forSpoken nsRange: NSRange) -> NSRange? {
        guard nsRange.location != NSNotFound else { return nil }
        let query = nsRange.location..<(nsRange.location + nsRange.length)
        guard let mapped = originalRange(forSpoken: query) else { return nil }
        return NSRange(location: mapped.lowerBound, length: mapped.count)
    }
}
