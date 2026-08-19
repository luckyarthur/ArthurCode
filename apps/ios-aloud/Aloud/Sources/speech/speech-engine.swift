import AVFoundation
import Foundation

/// The two ways an app like this can produce spoken audio.
///
/// They are not variations on a theme — they are different architectures, and
/// the difference is the whole subject of `ARCHITECTURE.md`.
enum EngineKind: String, CaseIterable, Identifiable, Codable {
    /// Synthesise ahead of playback into a file, keeping word timings as it
    /// goes; play the file. Costs a render up front, buys exact seeking,
    /// scrubbing, real time-stretch and a progress bar that means something.
    /// This is the shape Speechify's cloud voices force, and it is the default.
    case prerendered
    /// Hand the text to `AVSpeechSynthesizer` and highlight from its delegate
    /// callbacks. Starts instantly, but there is no audio object to seek in.
    case live

    var id: String { rawValue }

    var label: String {
        switch self {
        case .prerendered: "Rendered"
        case .live: "Live"
        }
    }

    var detail: String {
        switch self {
        case .prerendered: "Synthesise to a file with speech marks first. Exact scrubbing and speed."
        case .live: "Speak straight from the synthesiser. Instant start, no seeking."
        }
    }

    /// The engine that can actually play this voice.
    ///
    /// A preference for `.prerendered` is not always grantable: Personal Voice
    /// refuses to be written to a file. Resolving it here — once, in the type
    /// that names the choice — keeps every caller from having to remember.
    static func resolved(preference: EngineKind, for voice: AVSpeechSynthesisVoice) -> EngineKind {
        voice.canPrerender ? preference : .live
    }
}

/// What the reader needs from whatever is making sound. `ReaderController` talks
/// only to this, so swapping a local synthesiser for a streaming cloud voice is
/// one type, not a rewrite.
@MainActor
protocol SpeechEngine: AnyObject {
    var timeline: SpeechTimeline { get }
    var currentTime: TimeInterval { get }
    var duration: TimeInterval { get }
    /// False for engines with no addressable audio — the UI hides the scrubber.
    var canSeek: Bool { get }
    var isPlaying: Bool { get }

    var onWordIndex: ((Int) -> Void)? { get set }
    var onFinish: (() -> Void)? { get set }

    func load(document: Document, voice: AVSpeechSynthesisVoice, progress: @escaping (Double) -> Void) async throws
    func play(fromWord index: Int)
    func resume()
    func pause()
    func seek(toWord index: Int)
    func setRate(_ rate: Float)
    func stop()
}

enum SpeechError: LocalizedError {
    case renderFailed(String)
    case noVoice
    case cannotPrerender

    var errorDescription: String? {
        switch self {
        case .renderFailed(let why): "Could not render audio: \(why)"
        case .noVoice: "No speech voice is available on this device."
        case .cannotPrerender: "This voice cannot be recorded to a file, so it can only be played live."
        }
    }
}

enum AudioSession {
    /// `.playback` is what keeps audio alive when the screen locks; the app also
    /// declares the `audio` background mode. `.spokenAudio` tells the system this
    /// is speech, so it ducks and interrupts like a podcast rather than music.
    static func activate() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.allowBluetooth, .allowAirPlay])
        try? session.setActive(true)
    }

    static func deactivate() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

/// Playback speeds, Speechify-style: well past the 2× ceiling `AVAudioPlayer`
/// would impose, which is why the rendered engine drives an
/// `AVAudioUnitTimePitch` instead.
enum Speed {
    static let choices: [Float] = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5]

    /// `%g` drops trailing zeros without rounding away significant ones —
    /// `%.2g` turns 1.25 into "1.2" and 1.75 into "1.8", which are simply
    /// different speeds from the ones the buttons set.
    static func label(_ rate: Float) -> String {
        String(format: "%g×", rate)
    }

    /// Map a human multiplier onto `AVSpeechUtterance.rate`, whose 0…1 scale is
    /// neither linear nor documented in multiples. `AVSpeechUtteranceDefaultSpeechRate`
    /// (0.5) is 1×; the top of the scale is roughly 4×. Only the live engine
    /// needs this — the rendered engine gets exact ratios from the time-pitch
    /// unit, and this approximation is one more reason to prefer it.
    static func utteranceRate(for multiplier: Float) -> Float {
        let normal = AVSpeechUtteranceDefaultSpeechRate
        if multiplier <= 1 { return max(AVSpeechUtteranceMinimumSpeechRate, normal * multiplier) }
        let span = (multiplier - 1) / (4.5 - 1)
        return min(AVSpeechUtteranceMaximumSpeechRate, normal + span * (1 - normal))
    }
}
