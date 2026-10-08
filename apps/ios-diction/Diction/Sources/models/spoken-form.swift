import Foundation
import FoundationModels

/// One thing the passage writes one way and a reader says another way.
///
/// **This schema is the whole idea of the app.** The obvious design asks the
/// model to return the rewritten sentence; this one asks for the *edits*. The
/// difference is that an edit can be located — Swift searches for `written` in
/// the user's own text and finds exactly where it is — whereas a rewritten
/// sentence has no relationship to the original that anything can recover.
///
/// The alternative way to recover it would be to ask the model for character
/// offsets. Never do that. Offsets are arithmetic, and arithmetic is the thing a
/// 3B model is least reliable at; a single off-by-two silently corrupts every
/// highlight in the document.
@Generable(description: "A single span of text that is read aloud differently from how it is written.")
struct SpokenForm: Codable, Hashable {
    @Guide(description: "The text exactly as it appears in the passage, copied character for character including punctuation. Never a paraphrase, never re-typed from memory.")
    var written: String

    @Guide(description: "How that span should be read out loud, in ordinary words. 'nineteen ninety-six', not '1996'. Expand it fully; do not abbreviate it differently.")
    var spoken: String
}

/// What one pass of normalisation produces.
///
/// `.maximumCount` matters more than it looks. Without a ceiling the model
/// treats the array as something to fill and starts "normalising" ordinary
/// words — returning `written: "quickly", spoken: "quickly"` — which costs
/// tokens, costs latency, and buries the substitutions that matter in a list
/// nobody will read.
@Generable(description: "Every span in a passage that a reader would pronounce differently from how it is written.")
struct SpeechNormalisation: Codable, Hashable {
    @Guide(description: "Only spans that genuinely change when read aloud: numbers, dates, money, abbreviations, symbols, acronyms, units. Leave ordinary words alone entirely.", .maximumCount(12))
    var substitutions: [SpokenForm]
}
