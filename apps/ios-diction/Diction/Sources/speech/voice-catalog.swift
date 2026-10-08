import AVFoundation

/// Picking a voice. A deliberately thin version of the same idea in
/// `apps/ios-aloud/Aloud/Sources/speech/voice-catalog.swift`, which handles
/// per-language persistence, quality nagging and Personal Voice — none of which
/// this app is about.
enum VoiceCatalog {

    /// Everything installed, minus novelty voices, best quality first.
    ///
    /// Filter by *trait*, never by guessing from the name: the novelty voices
    /// are not consistently named and a name-based filter breaks in every
    /// locale but yours.
    static func selectableVoices() -> [AVSpeechSynthesisVoice] {
        AVSpeechSynthesisVoice.speechVoices()
            .filter { !$0.voiceTraits.contains(.isNoveltyVoice) }
            .sorted { lhs, rhs in
                lhs.quality.rank != rhs.quality.rank
                    ? lhs.quality.rank > rhs.quality.rank
                    : lhs.name < rhs.name
            }
    }

    static func voice(withIdentifier identifier: String?) -> AVSpeechSynthesisVoice? {
        if let identifier, let voice = AVSpeechSynthesisVoice(identifier: identifier) {
            return voice
        }
        return AVSpeechSynthesisVoice(language: AVSpeechSynthesisVoice.currentLanguageCode())
    }

    /// Whether the best installed voice for a language is still the compact one.
    ///
    /// Worth surfacing in any app that speaks: most people never learn the good
    /// voices exist, judge the synthesiser by the compact one, and conclude that
    /// on-device speech is bad. There is no public API to trigger the download —
    /// only to notice it has not happened.
    static func bestQualityIsCompact(forLanguage language: String) -> Bool {
        let best = AVSpeechSynthesisVoice.speechVoices()
            .filter { $0.language.hasPrefix(String(language.prefix(2))) }
            .map(\.quality.rank)
            .max()
        return (best ?? 1) <= 1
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

    /// `nil` for `.default` on purpose — the app names the good tiers and stays
    /// silent about the ordinary one rather than badging everything.
    var label: String? {
        switch self {
        case .premium: "Premium"
        case .enhanced: "Enhanced"
        default: nil
        }
    }
}
