import Foundation
import FoundationModels

/// Every way generation can fail, translated once, into something a person can
/// act on.
///
/// `error.localizedDescription` is not user-facing copy. It is written for you,
/// during debugging, and putting it on screen produces the genre of alert that
/// says "The operation couldn't be completed" over a journal entry somebody just
/// wrote about their divorce. The mapping below is the work: each case gets its
/// own sentence and its own recovery, because the recoveries genuinely differ —
/// one is retry, one is edit your text, one is wait, one is give up.
enum GenerationFailure: Equatable {
    /// The transcript plus the prompt plus the answer no longer fit in 4,096
    /// tokens. The only case here that is the app's fault rather than the
    /// situation's, and the only one with an automatic recovery — see
    /// `ReflectionWriter.reseat`.
    case contextWindowExceeded
    /// Safety filters rejected the input or the output. In a journal this fires
    /// on real entries about real bad days, so it must not read as an accusation.
    case guardrail
    /// The model does not handle the language the entry is written in.
    case unsupportedLanguage
    /// The model assets went away mid-flight — Apple Intelligence switched off,
    /// or storage was reclaimed.
    case assetsUnavailable
    /// The output did not fit its own schema. Rare, and usually a schema whose
    /// guides contradict each other.
    case decodingFailure
    /// Too many requests, or a background app asking for one. Transient.
    case rateLimited
    /// A second request on a session that is still answering the first.
    case concurrent
    /// A tool threw instead of returning a sentence.
    case toolFailed(name: String)
    /// The stream ended before every required field was written.
    case incomplete
    case other(String)

    init(_ error: Error) {
        if let error = error as? LanguageModelSession.GenerationError {
            switch error {
            case .exceededContextWindowSize: self = .contextWindowExceeded
            case .guardrailViolation: self = .guardrail
            case .unsupportedLanguageOrLocale: self = .unsupportedLanguage
            case .assetsUnavailable: self = .assetsUnavailable
            case .decodingFailure: self = .decodingFailure
            case .rateLimited: self = .rateLimited
            case .concurrentRequests: self = .concurrent
            default: self = .other(error.localizedDescription)
            }
        } else if let error = error as? LanguageModelSession.ToolCallError {
            self = .toolFailed(name: error.tool.name)
        } else if error is CancellationError {
            self = .incomplete
        } else {
            self = .other(error.localizedDescription)
        }
    }

    var message: String {
        switch self {
        case .contextWindowExceeded:
            "This conversation has got long enough that it no longer fits. Starting a fresh one with a summary of what you have said."
        case .guardrail:
            "Margin will not reflect on this entry. That is a limit of the on-device model, not a judgement of what you wrote — the entry is saved exactly as you typed it."
        case .unsupportedLanguage:
            "The on-device model does not read this language yet."
        case .assetsUnavailable:
            "Apple Intelligence became unavailable partway through. Your entry is saved."
        case .decodingFailure:
            "The reflection came back malformed. Trying again usually works."
        case .rateLimited:
            "Too many reflections at once. Give it a moment."
        case .concurrent:
            "Still working on the previous one."
        case .toolFailed(let name):
            "Searching past entries failed (\(name)). The reflection below was written without them."
        case .incomplete:
            "The reflection stopped early."
        case .other(let description):
            description
        }
    }

    /// Whether offering a retry button is honest. It is not, for a language the
    /// model cannot read or for text the guardrails have already rejected —
    /// those fail identically every time, and a retry button that always fails
    /// is worse than no button.
    var isRetryable: Bool {
        switch self {
        case .decodingFailure, .rateLimited, .concurrent, .incomplete, .toolFailed, .assetsUnavailable:
            true
        case .contextWindowExceeded, .guardrail, .unsupportedLanguage, .other:
            false
        }
    }

    /// Whether this is the app's problem to fix silently rather than the user's
    /// to read about.
    var isHandledAutomatically: Bool {
        self == .contextWindowExceeded
    }
}
