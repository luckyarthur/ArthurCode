import AVFoundation
import Foundation
import Observation

/// Listening preferences. Deliberately global rather than per-document: picking
/// a voice and a speed is something a user does once, and then every document
/// they open should sound the same.
@Observable
final class Settings {
    var rate: Float {
        didSet { defaults.set(rate, forKey: Key.rate) }
    }

    /// Voice choice is per language, not global: someone who reads English and
    /// French wants a voice for each, and picking one for the other's documents
    /// makes them unlistenable. Keyed by the document's detected language, with
    /// `*` standing in for "could not tell".
    private(set) var voiceByLanguage: [String: String] {
        didSet { defaults.set(voiceByLanguage, forKey: Key.voice) }
    }

    var engineKind: EngineKind {
        didSet { defaults.set(engineKind.rawValue, forKey: Key.engine) }
    }

    var autoScroll: Bool {
        didSet { defaults.set(autoScroll, forKey: Key.autoScroll) }
    }

    var fontSize: Double {
        didSet { defaults.set(fontSize, forKey: Key.fontSize) }
    }

    private let defaults: UserDefaults

    private enum Key {
        static let rate = "playback.rate"
        static let voice = "playback.voice"
        static let engine = "playback.engine"
        static let autoScroll = "reader.autoScroll"
        static let fontSize = "reader.fontSize"
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let storedRate = defaults.float(forKey: Key.rate)
        rate = Speed.choices.contains(storedRate) ? storedRate : 1.0
        voiceByLanguage = defaults.dictionary(forKey: Key.voice) as? [String: String] ?? [:]
        engineKind = EngineKind(rawValue: defaults.string(forKey: Key.engine) ?? "") ?? .prerendered
        autoScroll = defaults.object(forKey: Key.autoScroll) as? Bool ?? true
        fontSize = defaults.object(forKey: Key.fontSize) as? Double ?? 19
    }

    private static let anyLanguage = "*"

    func voiceIdentifier(forLanguage language: String?) -> String? {
        voiceByLanguage[language ?? Self.anyLanguage]
            ?? VoiceCatalog.defaultVoice(forLanguage: language)?.identifier
    }

    func voice(forLanguage language: String?) -> AVSpeechSynthesisVoice? {
        VoiceCatalog.voice(withIdentifier: voiceIdentifier(forLanguage: language))
    }

    func setVoice(_ identifier: String, forLanguage language: String?) {
        voiceByLanguage[language ?? Self.anyLanguage] = identifier
    }
}
