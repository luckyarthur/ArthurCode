import AVFoundation
import Foundation

/// The device's installed voices, grouped for a picker.
///
/// Speechify's selling point is hundreds of cloud voices; on-device the
/// catalogue is whatever the user has downloaded in Settings → Accessibility →
/// Spoken Content, plus a Personal Voice if they have banked one. Quality varies
/// enormously between the compact voices iOS ships with and the Enhanced or
/// Premium downloads, so the list puts the good ones first and names the
/// difference rather than hiding it — the gap is the main thing a local-only app
/// gives up, and it is one free download away from being closed.
enum VoiceCatalog {
    struct Group: Identifiable {
        let id: String
        let language: String
        let voices: [AVSpeechSynthesisVoice]
    }

    /// Every general-purpose voice. Novelty voices are excluded by *trait*, not
    /// by guessing from the name, and Personal Voice is excluded because it gets
    /// its own section — it is not interchangeable with the rest, since it
    /// cannot be pre-rendered.
    static func selectableVoices() -> [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices().filter {
            !$0.voiceTraits.contains(.isNoveltyVoice) && !$0.isPersonalVoice
        }
    }

    static func groups(preferring language: String? = nil) -> [Group] {
        let byLanguage = Dictionary(grouping: selectableVoices(), by: \.language)
        let current = language ?? preferredLanguage()

        return byLanguage
            .map { language, voices in
                Group(
                    id: language,
                    language: displayName(forLanguage: language),
                    voices: voices.sorted { lhs, rhs in
                        if lhs.quality.rank != rhs.quality.rank { return lhs.quality.rank > rhs.quality.rank }
                        return lhs.name < rhs.name
                    }
                )
            }
            .sorted { lhs, rhs in
                let lhsMatch = lhs.id.hasPrefix(current)
                let rhsMatch = rhs.id.hasPrefix(current)
                if lhsMatch != rhsMatch { return lhsMatch }
                return lhs.language < rhs.language
            }
    }

    static func voice(withIdentifier identifier: String?) -> AVSpeechSynthesisVoice? {
        if let identifier, let voice = AVSpeechSynthesisVoice(identifier: identifier) { return voice }
        return defaultVoice()
    }

    /// The best installed voice for a language code, which may be bare ("en") or
    /// full ("en-GB"). Prefix matching covers both, and quality ordering picks
    /// the downloaded Enhanced voice over the compact one that ships with iOS.
    static func defaultVoice(forLanguage language: String? = nil) -> AVSpeechSynthesisVoice? {
        let target = language ?? preferredLanguage()
        let all = selectableVoices()
        return matches(for: target, in: all).max(by: { $0.quality.rank < $1.quality.rank })
            ?? AVSpeechSynthesisVoice(language: target)
            ?? all.max(by: { $0.quality.rank < $1.quality.rank })
    }

    /// The best quality actually installed for a language.
    ///
    /// `.default` here means the user has only the compact voices — the ones
    /// that sound synthetic enough to put people off the whole app. That is
    /// worth telling them about, so the voice picker asks this.
    static func bestQuality(forLanguage language: String?) -> AVSpeechSynthesisVoiceQuality? {
        let target = language ?? preferredLanguage()
        return matches(for: target, in: selectableVoices()).map(\.quality).max(by: { $0.rank < $1.rank })
    }

    private static func matches(for target: String, in voices: [AVSpeechSynthesisVoice]) -> [AVSpeechSynthesisVoice] {
        let exact = voices.filter { $0.language == target }
        guard exact.isEmpty else { return exact }
        return voices.filter { $0.language.hasPrefix(target.prefix(2)) }
    }

    private static func preferredLanguage() -> String {
        AVSpeechSynthesisVoice.currentLanguageCode()
    }

    static func displayName(forLanguage code: String) -> String {
        Locale.current.localizedString(forIdentifier: code) ?? code
    }
}

extension AVSpeechSynthesisVoiceQuality {
    var rank: Int {
        switch self {
        case .premium: 3
        case .enhanced: 2
        default: 1
        }
    }

    var label: String? {
        switch self {
        case .premium: "Premium"
        case .enhanced: "Enhanced"
        default: nil
        }
    }

    /// Shown when a language has nothing better installed.
    var isCompact: Bool { rank == 1 }
}
