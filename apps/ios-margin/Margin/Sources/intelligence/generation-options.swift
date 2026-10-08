import Foundation
import FoundationModels

/// The two sampling profiles this app uses, named after the job rather than the
/// numbers, so call sites read as intent.
///
/// The split is the whole point: **extraction and prose want opposite
/// settings.** Sampling temperature buys variety, and variety is exactly what
/// you do not want from a classifier — the same entry analysed twice should not
/// land in two different moods. Prose is the reverse: greedy reflection prose
/// is stilted and repeats its own sentence shapes.
extension GenerationOptions {

    /// Classification and extraction. Greedy always takes the highest-probability
    /// token, so the same entry gives the same analysis within a single OS
    /// version.
    ///
    /// > Do not build a cache key out of this. Greedy is deterministic given a
    /// > fixed model, and the model is not fixed — it changes under you with an
    /// > OS update. Cache on the entry text, and treat a changed analysis as
    /// > normal.
    static var extraction: GenerationOptions {
        GenerationOptions(sampling: .greedy)
    }

    /// Reflection prose. `probabilityThreshold` is nucleus sampling: consider
    /// only the tokens making up the top 90% of probability mass, so the model
    /// stays varied without reaching for the long tail of nonsense.
    ///
    /// `maximumResponseTokens` is a floor under the worst case, not a target.
    /// It exists because a small model that loses the thread does not trail
    /// off — it writes until something stops it, and the thing that stops it
    /// should be you rather than the context window.
    static func prose(warmth: Double) -> GenerationOptions {
        GenerationOptions(
            sampling: .random(probabilityThreshold: 0.9),
            temperature: warmth,
            maximumResponseTokens: 320
        )
    }
}
