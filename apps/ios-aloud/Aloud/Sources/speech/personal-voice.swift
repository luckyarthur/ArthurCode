import AVFoundation
import Foundation
import Observation

/// Access to the user's Personal Voice.
///
/// This is the local answer to the one feature that genuinely needs a server
/// elsewhere: voice cloning. Apple banks the voice on the device from recordings
/// the user makes in Settings → Accessibility → Personal Voice, and an app may
/// ask to use it. Nothing leaves the phone, and nothing here talks to anything.
///
/// The permission is not a plist string and not a one-shot dialog we control —
/// it is a system prompt that only appears if the user has already created a
/// voice *and* left "Allow Apps to Request to Use" on. Every other outcome is a
/// state the UI has to explain rather than retry.
@MainActor
@Observable
final class PersonalVoiceAccess {
    enum State: Equatable {
        /// Never asked. The only state where prompting is meaningful.
        case notDetermined
        /// Asked and refused, or switched off in Settings.
        case denied
        /// No Personal Voice on this device — an older model, or the simulator,
        /// or the user has simply never recorded one.
        case unavailable
        /// Granted. `voices` is populated.
        case authorized

        var canRequest: Bool { self == .notDetermined }
    }

    private(set) var state: State = .notDetermined
    private(set) var voices: [AVSpeechSynthesisVoice] = []

    init() {
        refresh()
    }

    /// Ask the system. Safe to call when already authorized; it re-reads the
    /// voice list, which is how a voice recorded after launch shows up.
    func request() async {
        let status = await withCheckedContinuation { continuation in
            AVSpeechSynthesizer.requestPersonalVoiceAuthorization { status in
                continuation.resume(returning: status)
            }
        }
        apply(status)
    }

    /// Re-read without prompting — the voice list can change while the app is
    /// backgrounded, because banking happens in Settings.
    func refresh() {
        apply(AVSpeechSynthesizer.personalVoiceAuthorizationStatus)
    }

    private func apply(_ status: AVSpeechSynthesizer.PersonalVoiceAuthorizationStatus) {
        switch status {
        case .authorized:
            voices = AVSpeechSynthesisVoice.speechVoices().filter(\.isPersonalVoice)
            // Authorised but nothing banked is indistinguishable, to the user,
            // from not having the feature — so say the same thing.
            state = voices.isEmpty ? .unavailable : .authorized
        case .denied:
            voices = []
            state = .denied
        case .unsupported:
            voices = []
            state = .unavailable
        case .notDetermined:
            voices = []
            state = .notDetermined
        @unknown default:
            voices = []
            state = .unavailable
        }
    }

    /// What to tell the user, given where they are.
    var explanation: String {
        switch state {
        case .notDetermined:
            "Read in your own voice. Personal Voice is created on this device in Settings → Accessibility → Personal Voice, and never leaves it."
        case .denied:
            "Aloud was not allowed to use your Personal Voice. Turn it back on in Settings → Accessibility → Personal Voice → Allow Apps to Request to Use."
        case .unavailable:
            "No Personal Voice on this device. Create one in Settings → Accessibility → Personal Voice — it needs a recent iPhone or iPad, and about fifteen minutes of reading aloud."
        case .authorized:
            "Your Personal Voice is on this device only. Apple does not allow it to be recorded to a file, so it plays through the live engine — which means no scrubbing."
        }
    }
}

extension AVSpeechSynthesisVoice {
    var isPersonalVoice: Bool {
        voiceTraits.contains(.isPersonalVoice)
    }

    /// Whether this voice can be synthesised ahead of time into a file.
    ///
    /// Personal Voice cannot: `AVSpeechSynthesizer.write` refuses it and speaks
    /// through the output channel instead — deliberately, since a file would be
    /// a copy of someone's cloned voice. Everything downstream has to respect
    /// this, so it is a property of the voice rather than a special case buried
    /// in the renderer.
    var canPrerender: Bool {
        !isPersonalVoice
    }
}
