import AVFoundation
import Foundation

/// Speaks straight out of `AVSpeechSynthesizer` and highlights from its
/// delegate callbacks.
///
/// This is the obvious way to build a read-aloud app, and it is here to show
/// what it costs. There is no audio object, so: no scrubber, no duration, no
/// resume-at-a-timestamp, and a speed change means stopping and re-speaking from
/// the current word. What it buys is a start with no wait at all, which is why a
/// real app keeps a path like this for the first paragraph while the rest
/// renders.
@MainActor
final class LiveEngine: NSObject, SpeechEngine, AVSpeechSynthesizerDelegate {
    private(set) var timeline = SpeechTimeline.empty

    var onWordIndex: ((Int) -> Void)?
    var onFinish: (() -> Void)?

    private let synthesizer = AVSpeechSynthesizer()
    private var text = ""
    private var voice: AVSpeechSynthesisVoice?
    private var rate: Float = 1
    /// UTF-16 offset the current utterance starts at, since we speak a suffix of
    /// the document rather than the whole thing after a seek.
    private var base = 0
    private var wordIndex = 0

    var canSeek: Bool { false }
    var isPlaying: Bool { synthesizer.isSpeaking && !synthesizer.isPaused }
    var currentTime: TimeInterval { 0 }
    var duration: TimeInterval { 0 }

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func load(document: Document, voice: AVSpeechSynthesisVoice, progress: @escaping (Double) -> Void) async throws {
        text = document.text
        self.voice = voice
        // No audio to make, so the timeline is character ranges only: the word
        // table still has to exist for the view to have something to highlight.
        timeline = SpeechTimeline(chunks: Tokenizer.chunks(of: document.text), durationMs: 0)
        progress(1)
    }

    func play(fromWord index: Int) {
        guard !timeline.words.isEmpty else { return }
        let clamped = min(max(0, index), timeline.words.count - 1)
        wordIndex = clamped
        base = timeline.words[clamped].start
        synthesizer.stopSpeaking(at: .immediate)

        let ns = text as NSString
        guard base < ns.length else { onFinish?(); return }
        let utterance = AVSpeechUtterance(string: ns.substring(from: base))
        utterance.voice = voice
        utterance.rate = Speed.utteranceRate(for: rate)
        synthesizer.speak(utterance)
        onWordIndex?(clamped)
    }

    func resume() {
        if synthesizer.isPaused {
            synthesizer.continueSpeaking()
        } else if !synthesizer.isSpeaking {
            play(fromWord: wordIndex)
        }
    }

    func pause() {
        synthesizer.pauseSpeaking(at: .word)
    }

    func seek(toWord index: Int) {
        let wasSpeaking = isPlaying
        wordIndex = index
        if wasSpeaking {
            play(fromWord: index)
        } else {
            synthesizer.stopSpeaking(at: .immediate)
            onWordIndex?(index)
        }
    }

    /// No time-stretch to turn: the only way to change speed is to say it again.
    func setRate(_ rate: Float) {
        self.rate = rate
        if isPlaying { play(fromWord: wordIndex) }
    }

    func stop() {
        synthesizer.stopSpeaking(at: .immediate)
    }

    nonisolated func speechSynthesizer(
        _ synthesizer: AVSpeechSynthesizer,
        willSpeakRangeOfSpeechString characterRange: NSRange,
        utterance: AVSpeechUtterance
    ) {
        MainActor.assumeIsolated {
            let location = base + characterRange.location
            guard let index = index(forCharacterOffset: location) else { return }
            wordIndex = index
            onWordIndex?(index)
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        MainActor.assumeIsolated { onFinish?() }
    }

    /// The synthesiser's tokens are not our tokens, so match on "the last word
    /// that starts at or before this offset" rather than expecting equality.
    private func index(forCharacterOffset offset: Int) -> Int? {
        let words = timeline.words
        guard !words.isEmpty else { return nil }
        var low = 0, high = words.count - 1, found: Int? = nil
        while low <= high {
            let mid = (low + high) / 2
            if words[mid].start <= offset {
                found = mid
                low = mid + 1
            } else {
                high = mid - 1
            }
        }
        return found
    }
}
