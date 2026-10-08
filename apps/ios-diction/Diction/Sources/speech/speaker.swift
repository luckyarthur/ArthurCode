import AVFoundation
import Observation

/// Speaks a passage and reports which part of the **user's** text is being read.
///
/// The one interesting line in this file is in `handleWillSpeak`: the range that
/// arrives from `AVSpeechSynthesizer` indexes the string the synthesiser was
/// given, and the range that leaves indexes the string the user is looking at.
/// That translation happens here and nowhere else — no view, no store and no
/// model in this app knows that the spoken text and the written text can differ.
///
/// The A/B that the whole app exists to demonstrate needs no special path: to
/// hear the passage undirected, hand `speak` an `Alignment.identity`. Same
/// method, same delegate, same highlighting — the only difference is which
/// string was synthesised.
@Observable
@MainActor
final class Speaker {
    /// The range **in the original passage** currently being spoken.
    private(set) var highlighted: NSRange?
    private(set) var isSpeaking = false

    private let synthesizer = AVSpeechSynthesizer()
    private let delegate = SpeechDelegate()
    private var alignment: Alignment?

    init() {
        delegate.willSpeak = { [weak self] range in self?.handleWillSpeak(range) }
        delegate.didFinish = { [weak self] in self?.handleStopped() }
        delegate.didCancel = { [weak self] in self?.handleStopped() }
        synthesizer.delegate = delegate
    }

    func speak(_ alignment: Alignment, voice: AVSpeechSynthesisVoice?, rate: Float) {
        stop()
        configureAudioSession()

        self.alignment = alignment

        let utterance = AVSpeechUtterance(string: alignment.spoken)
        utterance.voice = voice
        utterance.rate = rate

        // Left at their defaults, and named here because they are the levers
        // this app does not pull. `pitchMultiplier` (0.5–2.0), `volume` (0–1),
        // and `preUtteranceDelay` / `postUtteranceDelay` are per-utterance
        // prosody — the raw material for model-directed delivery, which is
        // deliberately out of scope. See §2 and §9 of
        // docs/ios-foundation-models/04-directing-speech.md.
        //
        // utterance.pitchMultiplier = 1.0
        // utterance.volume = 1.0
        // utterance.preUtteranceDelay = 0

        isSpeaking = true
        synthesizer.speak(utterance)
    }

    func stop() {
        guard synthesizer.isSpeaking else { return }
        synthesizer.stopSpeaking(at: .immediate)
        handleStopped()
    }

    /// Rate changes take effect on the next utterance, not this one.
    ///
    /// `AVSpeechUtterance.rate` is fixed once speaking starts, so the only way
    /// to change speed live is to stop and re-speak — which loses your place.
    /// Aloud avoids this by rendering to a file and time-stretching with
    /// `AVAudioUnitTimePitch`; that costs a whole pre-render pipeline, which is
    /// the right trade for a reading app and the wrong one for a workbench.
    var supportsLiveRateChange: Bool { false }

    private func handleWillSpeak(_ spokenRange: NSRange) {
        guard let alignment else { return }
        highlighted = alignment.originalNSRange(forSpoken: spokenRange)
    }

    private func handleStopped() {
        isSpeaking = false
        highlighted = nil
    }

    /// `.playback` so speech is audible with the ringer switch set to silent,
    /// which is where most phones live. Without this the app appears broken to
    /// anyone who never unmutes.
    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio)
        try? session.setActive(true)
    }
}

/// A plain delegate object holding closures.
///
/// `AVSpeechSynthesizerDelegate` is an `NSObject` protocol whose methods are not
/// main-actor-isolated, so conforming `Speaker` to it directly means fighting
/// actor isolation for three callbacks. A separate object that owns closures is
/// less clever and considerably shorter.
private final class SpeechDelegate: NSObject, AVSpeechSynthesizerDelegate {
    var willSpeak: ((NSRange) -> Void)?
    var didFinish: (() -> Void)?
    var didCancel: (() -> Void)?

    func speechSynthesizer(
        _ synthesizer: AVSpeechSynthesizer,
        willSpeakRangeOfSpeechString characterRange: NSRange,
        utterance: AVSpeechUtterance
    ) {
        let handler = willSpeak
        Task { @MainActor in handler?(characterRange) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let handler = didFinish
        Task { @MainActor in handler?() }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        let handler = didCancel
        Task { @MainActor in handler?() }
    }
}
