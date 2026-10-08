import Foundation
import FoundationModels
import Observation

/// Whether there is a model to talk to, and what to tell the user when there
/// is not.
///
/// **Availability is not a launch-time constant.** It is not a device
/// capability you can check once in `didFinishLaunching` and cache. A user can
/// switch Apple Intelligence on in Settings while your app is in the
/// background, and the model assets download after enrolment — so a device that
/// reports `.modelNotReady` at 09:00 reports `.available` at 09:04 with no
/// relaunch. `SystemLanguageModel` is `@Observable` precisely so you can follow
/// that; the re-arming `withObservationTracking` below is how you do it outside
/// a SwiftUI view body.
@Observable
@MainActor
final class ModelAvailability {
    enum Status: Equatable {
        case available
        /// The hardware cannot run it. A17 Pro / M-series only, and no software
        /// update will change it. This is the one case that is permanent.
        case deviceNotEligible
        /// Eligible hardware, but the user has not turned Apple Intelligence on.
        case notEnabled
        /// Enabled, but the assets are still downloading or the device is too
        /// low on space or too hot. Transient — retry rather than despair.
        case notReady
        /// A reason added after this app was compiled.
        case unknown

        var isAvailable: Bool { self == .available }
    }

    private(set) var status: Status = .unknown

    private let model = SystemLanguageModel.default

    init() {
        observeAvailability()
    }

    /// Reads the availability and re-arms. `withObservationTracking` fires its
    /// `onChange` exactly once, so the handler has to call back into this
    /// method or the app sees the first change and no others — a bug that looks
    /// like "it works, but only if you toggle the setting once".
    private func observeAvailability() {
        withObservationTracking {
            status = Self.status(for: model.availability)
        } onChange: { [weak self] in
            Task { @MainActor in self?.observeAvailability() }
        }
    }

    private static func status(for availability: SystemLanguageModel.Availability) -> Status {
        switch availability {
        case .available:
            return .available
        case .unavailable(let reason):
            switch reason {
            case .deviceNotEligible: return .deviceNotEligible
            case .appleIntelligenceNotEnabled: return .notEnabled
            case .modelNotReady: return .notReady
            @unknown default: return .unknown
            }
        @unknown default:
            return .unknown
        }
    }

    /// Whether the model can read what the user has written. English-only
    /// content in a journal is not a safe assumption, and the failure mode for
    /// an unsupported language is a `GenerationError`, not a bad answer.
    static var supportedLanguages: Set<Locale.Language> {
        SystemLanguageModel.default.supportedLanguages
    }

    static func supportsCurrentLocale() -> Bool {
        supportedLanguages.contains { $0.isEquivalent(to: Locale.current.language) }
    }
}

extension ModelAvailability.Status {
    /// Copy for `UnavailableView`. Written per case because "AI unavailable" is
    /// useless to all four audiences: one of them needs to buy a phone, one
    /// needs to open Settings, one needs to wait, and one needs to be left
    /// alone with a synthesiser that reads perfectly well without any of this.
    var headline: String {
        switch self {
        case .available: "Ready"
        case .deviceNotEligible: "This iPhone reads it as written"
        case .notEnabled: "Apple Intelligence is off"
        case .notReady: "Getting ready"
        case .unknown: "Normalisation is unavailable"
        }
    }

    var detail: String {
        switch self {
        case .available:
            "The model is on device and offline."
        case .deviceNotEligible:
            """
            Working out how text should be read aloud needs an iPhone with Apple \
            Intelligence. Everything else works: passages are read by the same \
            synthesiser, using its own built-in normalisation, which is decent on \
            prose and weak on dates, money and abbreviations.
            """
        case .notEnabled:
            "Turn on Apple Intelligence in Settings and Diction will start working out how each passage should be read."
        case .notReady:
            "The model is still downloading, or the iPhone is low on space. Try again shortly."
        case .unknown:
            "The model reported a state this version of Diction does not recognise."
        }
    }

    /// Whether to offer Settings. Only one case can act on it — offering it to
    /// someone holding an iPhone 14 is a link to a screen with nothing on it.
    var offersSettings: Bool { self == .notEnabled }
}
