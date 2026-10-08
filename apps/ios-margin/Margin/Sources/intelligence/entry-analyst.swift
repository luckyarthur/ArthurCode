import Foundation
import FoundationModels
import Observation

/// Turns an entry into an `EntryAnalysis`, streaming as it goes.
///
/// Extraction is streamed even though the result is stored, because the schema
/// is ordered so that streaming *reads* as thinking: themes appear, then the
/// people in them, then a mood, then a title. The alternative — a spinner for
/// three seconds and then everything at once — is the same latency and feels
/// like twice as much.
@Observable
@MainActor
final class EntryAnalyst {
    /// The value so far. Every field is optional because at any instant most of
    /// them have not been written yet. Views bind to this.
    private(set) var draft: EntryAnalysis.PartiallyGenerated?
    private(set) var error: GenerationFailure?
    private(set) var isRunning = false

    private var session: LanguageModelSession?

    /// Analyses one entry and returns the finished value.
    ///
    /// A fresh session per entry, deliberately. Entries are independent, and a
    /// reused session would carry every previous entry in its transcript — which
    /// costs context, leaks the last entry's people into this one's answer, and
    /// eventually overflows for no benefit at all.
    func analyse(_ entry: Entry) async -> EntryAnalysis? {
        guard !isRunning else { return nil }
        isRunning = true
        error = nil
        draft = nil
        defer { isRunning = false }

        let session = SessionFactory.analysisSession()
        self.session = session

        do {
            let stream = session.streamResponse(
                to: SessionFactory.analysisPrompt(for: entry),
                generating: EntryAnalysis.self,
                options: .extraction
            )

            var last: EntryAnalysis.PartiallyGenerated?
            for try await partial in stream {
                last = partial.content
                draft = partial.content
            }

            // A stream that ended is not the same as a stream that finished. It
            // can stop early — cancelled, token cap hit — leaving required
            // fields unwritten, and `PartiallyGenerated` cannot tell you which
            // case you are in. `complete` is the check.
            guard let analysis = last?.complete else {
                error = .incomplete
                return nil
            }
            return analysis
        } catch {
            self.error = GenerationFailure(error)
            return nil
        }
    }

    func cancel() {
        session = nil
        isRunning = false
    }
}

/// `PartiallyGenerated` is a mirror of the type with every guaranteed field made
/// optional — that is all the macro does. Unwrapping it by hand is what turns a
/// snapshot back into the real value, and writing this out is the clearest way
/// to see what the streaming type actually is.
///
/// `openQuestion` is not unwrapped because it was optional to begin with: the
/// model is allowed to omit it, and a missing one is an answer, not a gap.
extension EntryAnalysis.PartiallyGenerated {
    var complete: EntryAnalysis? {
        guard
            let themes,
            let people,
            let places,
            let mood,
            let intensity,
            let title
        else { return nil }

        return EntryAnalysis(
            themes: themes,
            people: people,
            places: places,
            mood: mood,
            intensity: intensity,
            title: title,
            openQuestion: openQuestion
        )
    }
}
