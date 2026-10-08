import Foundation
import FoundationModels
import Observation

/// Writes the reflection, then keeps the conversation going.
///
/// This is the one long-lived session in the app. Analysis is a fresh session
/// per entry because entries are independent; a reflection is a conversation,
/// so it accumulates — which is what makes it the only place that can overflow
/// the context window, and the only place that has to handle it.
@Observable
@MainActor
final class ReflectionWriter {
    /// The reflection so far. Assigned, never appended to — see `consume`.
    private(set) var text = ""
    private(set) var isStreaming = false
    private(set) var failure: GenerationFailure?
    /// Whether the model reached for the journal on the last turn. Surfaced in
    /// the UI because "it read four of your old entries to write this" is
    /// something the user is entitled to know, even offline.
    private(set) var consultedPastEntries = false

    private var session: LanguageModelSession?
    private var corpus: [Entry] = []
    private var warmth: Double = 0.7
    private var maySearchPast = true

    private(set) var conversationID = UUID()

    // MARK: - Opening

    /// Builds the session for an entry and warms it, without generating
    /// anything.
    ///
    /// `prewarm()` loads the model and processes the instructions ahead of the
    /// first prompt. It buys perhaps a few hundred milliseconds off
    /// time-to-first-token — worth having, and worth *not* calling
    /// speculatively: it is real work on a battery, so it belongs at the moment
    /// intent becomes clear (the reader opened the entry) rather than at launch.
    func prepare(for entry: Entry, corpus: [Entry], settings: Settings) {
        self.corpus = corpus
        self.warmth = settings.reflectionWarmth
        self.maySearchPast = settings.allowsPastEntrySearch
        self.conversationID = entry.conversationID ?? UUID()

        let session = SessionFactory.reflectionSession(tools: tools())
        session.prewarm()
        self.session = session
    }

    private func tools() -> [any Tool] {
        guard maySearchPast else { return [] }
        return [EntrySearchTool(corpus: corpus)]
    }

    // MARK: - Turns

    /// The opening reflection. Returns the finished text so the caller can
    /// persist it.
    @discardableResult
    func reflect(on entry: Entry) async -> String? {
        await run(
            prompt: SessionFactory.reflectionPrompt(for: entry, maySearchPast: maySearchPast),
            rawText: entry.text
        )
    }

    /// A follow-up question from the user. Same session, so the model still has
    /// the entry and everything already said about it.
    @discardableResult
    func ask(_ question: String) async -> String? {
        await run(prompt: Prompt(SessionFactory.fenced(question)), rawText: question)
    }

    /// `rawText` is the same content as `prompt`, kept as a plain string purely
    /// so the overflow path can rebuild the prompt for a new session. `Prompt`
    /// is an opaque builder output, not something you can read back out.
    private func run(prompt: Prompt, rawText: String) async -> String? {
        guard let session, !session.isResponding else {
            // `isResponding` is the guard against `.concurrentRequests`. A
            // session answers one prompt at a time, and a double-tapped button
            // is the ordinary way to discover that.
            failure = .concurrent
            return nil
        }

        isStreaming = true
        failure = nil
        text = ""
        consultedPastEntries = false
        defer { isStreaming = false }

        do {
            for try await partial in session.streamResponse(to: prompt, options: .prose(warmth: warmth)) {
                apply(snapshot: partial.content)
            }
            consultedPastEntries = Self.usedTool(in: session.transcript)
            return text
        } catch {
            let failure = GenerationFailure(error)

            // The one failure the app fixes rather than reports.
            if failure == .contextWindowExceeded {
                return await reseat(retrying: rawText)
            }

            self.failure = failure
            // A tool failure still leaves a usable answer sometimes, so whatever
            // streamed before the throw is kept rather than blanked.
            return text.isEmpty ? nil : text
        }
    }

    /// Takes one element off a response stream.
    ///
    /// > **The gotcha that shapes every streaming UI you will write.** Each
    /// > element is a *snapshot of the whole answer so far*, not the delta since
    /// > the last one. Assignment is correct. `text += partial.content`
    /// > compiles, runs, and prints the answer roughly triangularly — the first
    /// > words dozens of times, the last words once. It is the most common
    /// > Foundation Models bug, and on screen it looks like a model problem
    /// > rather than a loop problem.
    ///
    /// It is a one-line method so that the rule lives in exactly one place and
    /// every stream loop in the app visibly obeys it.
    private func apply(snapshot: String) {
        text = snapshot
    }

    // MARK: - Overflow

    /// Recovers from `exceededContextWindowSize` by summarising the dead session
    /// and carrying the summary into a new one.
    ///
    /// The ordering is the subtle part. The digest has to be generated by the
    /// *old* session, because the old session is the only thing that holds the
    /// transcript being summarised — but the old session is the one that just
    /// overflowed. It works because the failed prompt was never added to the
    /// transcript, so there is room for one short greedy request, and because
    /// the digest schema is small. If even that fails, drop to a bare session
    /// rather than losing the conversation entirely.
    private func reseat(retrying rawText: String) async -> String? {
        let digest = await digestOfCurrentSession()

        let fresh = SessionFactory.continuationSession(tools: tools())
        session = fresh

        let seeded = digest.map {
            SessionFactory.continuationPrompt(digest: $0, userText: rawText)
        } ?? Prompt(SessionFactory.fenced(rawText))

        do {
            for try await partial in fresh.streamResponse(to: seeded, options: .prose(warmth: warmth)) {
                apply(snapshot: partial.content)
            }
            consultedPastEntries = Self.usedTool(in: fresh.transcript)
            return text
        } catch {
            failure = GenerationFailure(error)
            return nil
        }
    }

    private func digestOfCurrentSession() async -> ConversationDigest? {
        guard let session else { return nil }
        let response = try? await session.respond(
            to: SessionFactory.digestPrompt(),
            generating: ConversationDigest.self,
            options: .extraction
        )
        return response?.content
    }

    // MARK: - Transcript

    /// Whether any turn in the transcript called a tool. `Transcript` is the
    /// session's memory made inspectable — it is how you find out what actually
    /// happened inside a `respond` call, which is otherwise opaque.
    private static func usedTool(in transcript: Transcript) -> Bool {
        transcript.contains { entry in
            if case .toolCalls = entry { return true }
            return false
        }
    }

    func persistTranscript() {
        guard let session else { return }
        TranscriptStore.shared.save(session.transcript, id: conversationID)
    }

    /// The conversation as the UI should draw it, derived from the session's own
    /// transcript rather than from a parallel array the view maintains. There is
    /// exactly one record of what was said, and this is a view onto it.
    func displayTurns() -> [TranscriptStore.DisplayTurn] {
        guard let session else { return [] }
        return TranscriptStore.displayTurns(in: session.transcript)
    }

    /// Rebuilds a session from a saved transcript, so reopening an entry
    /// tomorrow resumes the conversation instead of restarting it.
    func restore(entry: Entry, corpus: [Entry], settings: Settings) {
        prepare(for: entry, corpus: corpus, settings: settings)
        guard
            let conversationID = entry.conversationID,
            let transcript = TranscriptStore.shared.load(conversationID)
        else { return }

        self.conversationID = conversationID
        // A session built from a transcript takes its instructions from that
        // transcript's first entry, so they are not passed again here.
        session = LanguageModelSession(tools: tools(), transcript: transcript)
    }
}
