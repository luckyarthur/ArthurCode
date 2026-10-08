import Foundation
import Observation

/// Three preferences, in `UserDefaults`.
@Observable
final class Settings {
    /// Which voice reads. Stored as an `AVSpeechSynthesisVoice` identifier;
    /// resolved through `VoiceCatalog` because a voice can be uninstalled
    /// between launches.
    var voiceIdentifier: String? {
        didSet { UserDefaults.standard.set(voiceIdentifier, forKey: Keys.voice) }
    }

    /// Speaking rate, passed straight to `AVSpeechUtterance.rate`. Diction
    /// re-speaks to change rate rather than time-stretching audio, because it
    /// never renders to a file in the first place — see `Speaker`.
    var rate: Float {
        didSet { UserDefaults.standard.set(rate, forKey: Keys.rate) }
    }

    /// Whether opening a passage normalises it immediately. Off is a legitimate
    /// preference: normalisation adds a second or two before the first word, and
    /// on easy prose it buys almost nothing.
    var normaliseOnOpen: Bool {
        didSet { UserDefaults.standard.set(normaliseOnOpen, forKey: Keys.normaliseOnOpen) }
    }

    private enum Keys {
        static let voice = "speech.voice"
        static let rate = "speech.rate"
        static let normaliseOnOpen = "speech.normaliseOnOpen"
    }

    init() {
        let defaults = UserDefaults.standard
        defaults.register(defaults: [
            Keys.rate: 0.5,
            Keys.normaliseOnOpen: true,
        ])
        voiceIdentifier = defaults.string(forKey: Keys.voice)
        rate = defaults.float(forKey: Keys.rate)
        normaliseOnOpen = defaults.bool(forKey: Keys.normaliseOnOpen)
    }
}
