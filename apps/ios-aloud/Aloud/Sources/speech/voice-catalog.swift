import AVFoundation
import Foundation

/// The device's installed voices, grouped for a picker.
///
/// Speechify's own selling point is hundreds of cloud voices; on-device the
/// catalogue is whatever the user has downloaded in Settings → Accessibility →
/// Spoken Content. Quality varies wildly between `.default` compact voices and
/// `.enhanced` / `.premium` downloads, so the list is ordered to put the good
/// ones first and labels the difference rather than hiding it.
enum VoiceCatalog {
    struct Group: Identifiable {
        let id: String
        let language: String
        let voices: [AVSpeechSynthesisVoice]
    }

    static func groups(preferring language: String? = nil) -> [Group] {
        let voices = AVSpeechSynthesisVoice.speechVoices()
            .filter { !$0.name.contains("(") }
        let byLanguage = Dictionary(grouping: voices, by: \.language)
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
        let all = AVSpeechSynthesisVoice.speechVoices()
        let candidates = all.filter { $0.language == target }
            .presentOr(all.filter { $0.language.hasPrefix(target.prefix(2)) })
        return candidates.max(by: { $0.quality.rank < $1.quality.rank })
            ?? AVSpeechSynthesisVoice(language: target)
            ?? all.max(by: { $0.quality.rank < $1.quality.rank })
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
}

private extension Array {
    /// Self when it has anything in it, otherwise the fallback.
    func presentOr(_ fallback: [Element]) -> [Element] {
        isEmpty ? fallback : self
    }
}
