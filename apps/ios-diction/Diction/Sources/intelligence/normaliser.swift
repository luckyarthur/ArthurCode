import Foundation
import FoundationModels
import NaturalLanguage
import Observation

/// Works out how a passage should be read, one chunk at a time.
///
/// The output is a list of substitutions, never a rewritten string. Everything
/// downstream — the alignment, the highlight, the inspector — depends on that
/// choice, and `SpokenForm` explains why.
@Observable
@MainActor
final class Normaliser {
    private(set) var isRunning = false
    private(set) var failure: GenerationFailure?
    /// Chunks finished / chunks total, for a determinate progress bar. A long
    /// passage is several seconds of work and an indeterminate spinner for that
    /// long reads as a hang.
    private(set) var progress: (done: Int, total: Int)?

    /// Runs the model over `text` and returns substitutions that were actually
    /// located in it, plus the number discarded.
    ///
    /// Returns whatever it managed on a mid-way failure rather than throwing it
    /// all away. Partial normalisation is strictly better than none here: the
    /// passage is readable either way, and the substitutions found before the
    /// error are still correct.
    func normalise(text: String) async -> (applied: [SpokenForm], rejected: Int) {
        guard !isRunning else { return ([], 0) }
        isRunning = true
        failure = nil
        defer { isRunning = false; progress = nil }

        let pieces = Self.chunks(of: text)
        progress = (0, pieces.count)

        var proposed: [SpokenForm] = []

        for (index, piece) in pieces.enumerated() {
            do {
                let session = SessionFactory.normalisationSession()
                let response = try await session.respond(
                    to: SessionFactory.normalisationPrompt(for: piece),
                    generating: SpeechNormalisation.self,
                    options: .extraction
                )
                proposed.append(contentsOf: response.content.substitutions)
                progress = (index + 1, pieces.count)
            } catch {
                failure = GenerationFailure(error)
                break
            }
        }

        // Resolve against the **whole** passage, not chunk by chunk.
        //
        // This is the payoff for asking the model for edits rather than output:
        // a substitution is located by searching the full text, so it does not
        // matter which chunk proposed it, and it applies to every occurrence.
        // A chunking bug can therefore cost a missed expansion — it can never
        // produce a wrong offset, because no offset ever crossed a chunk
        // boundary in the first place.
        let deduped = Self.dedupe(proposed)
        let result = AlignmentBuilder.build(original: text, substitutions: deduped)
        return (result.applied, result.unmatched.count)
    }

    /// Keeps the first proposal for each written form.
    ///
    /// > **The known limitation of this design.** Substitutions are matched by
    /// > text, so one written form gets one reading across the whole passage. A
    /// > passage using "St." as both "Saint" and "Street" cannot be served by two
    /// > entries both saying `written: "St."` — the first wins everywhere. The
    /// > mitigation is in the instructions, which tell the model to widen the
    /// > written form ("St. Louis", "Main St.") when a token reads two ways, and
    /// > `AlignmentBuilder` resolves longest-first so the widened one takes
    /// > precedence. It is a mitigation, not a fix: the alternative is
    /// > model-supplied offsets, which would be worse.
    private static func dedupe(_ forms: [SpokenForm]) -> [SpokenForm] {
        var seen = Set<String>()
        return forms.filter { form in
            guard !seen.contains(form.written) else { return false }
            seen.insert(form.written)
            return true
        }
    }

    /// Splits on sentence boundaries, packing sentences up to `maximumLength`.
    ///
    /// Sentence boundaries rather than a fixed cut because context is what makes
    /// this task worth a model at all — splitting "St. Louis" across two requests
    /// destroys the only information that disambiguates it. `NLTokenizer` also
    /// knows that the full stop in "St." is not a sentence end, which a naive
    /// split on ". " does not.
    static func chunks(of text: String, maximumLength: Int = 1200) -> [String] {
        guard text.count > maximumLength else { return text.isEmpty ? [] : [text] }

        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = text

        var chunks: [String] = []
        var current = ""

        tokenizer.enumerateTokens(in: text.startIndex..<text.endIndex) { range, _ in
            let sentence = String(text[range])
            if !current.isEmpty && current.count + sentence.count > maximumLength {
                chunks.append(current)
                current = ""
            }
            current += sentence
            return true
        }

        if !current.isEmpty { chunks.append(current) }
        // A single sentence longer than the budget is left whole rather than cut
        // mid-clause. It may overflow, in which case that chunk fails and the
        // rest still succeed — better than guaranteeing a bad split.
        return chunks.isEmpty ? [text] : chunks
    }
}
