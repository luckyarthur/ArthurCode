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
    /// The passage plus instructions plus the answer no longer fit in 4,096
    /// tokens. Handled automatically by splitting — see `Normaliser.chunks`.
    case contextWindowExceeded
    /// Safety filters rejected the input or the output. Pasted text is arbitrary,
    /// so this will happen, and the honest recovery is to speak it unchanged.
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
        } else if error is CancellationError {
            self = .incomplete
        } else {
            self = .other(error.localizedDescription)
        }
    }

    var message: String {
        switch self {
        case .contextWindowExceeded:
            "This passage is too long to work through in one pass. It is being split into smaller sections."
        case .guardrail:
            "The model declined to work on part of this passage. It will still be read aloud, using the synthesiser's own pronunciation."
        case .unsupportedLanguage:
            "The on-device model does not read this language yet. The passage will be spoken as written."
        case .assetsUnavailable:
            "Apple Intelligence became unavailable partway through. The passage will be spoken as written."
        case .decodingFailure:
            "The pronunciation list came back malformed. Trying again usually works."
        case .rateLimited:
            "Too many passages at once. Give it a moment."
        case .concurrent:
            "Still working on the previous passage."
        case .incomplete:
            "The pronunciation list stopped early. Whatever was found has been applied."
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
        case .decodingFailure, .rateLimited, .concurrent, .incomplete, .assetsUnavailable:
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
