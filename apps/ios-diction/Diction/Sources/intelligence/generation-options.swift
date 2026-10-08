import Foundation
import FoundationModels

/// One sampling profile, because this app only ever does one kind of work.
///
/// Diction has no prose generation at all — every request is extraction, so
/// every request is greedy. Margin needs two profiles because it also writes;
/// carrying the second one here would be a setting nothing selects.
extension GenerationOptions {

    /// Greedy always takes the highest-probability token, so the same passage
    /// yields the same pronunciation list within a single OS version — which
    /// matters here more than it does in most apps, because a passage that reads
    /// "nineteen ninety-six" on Monday and "one thousand nine hundred
    /// ninety-six" on Tuesday reads as a bug even though both are defensible.
    ///
    /// > Do not build a cache key out of this. Greedy is deterministic given a
    /// > fixed model, and the model is not fixed — it changes under you with an
    /// > OS update. Cache on the passage text, and treat a changed list as
    /// > normal.
    static var extraction: GenerationOptions {
        GenerationOptions(sampling: .greedy)
    }
}
