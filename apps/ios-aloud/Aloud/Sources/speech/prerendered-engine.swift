import AVFoundation
import Foundation

/// Plays a rendered file and highlights from its speech marks.
///
/// The signal path is `AVAudioPlayerNode → AVAudioUnitTimePitch → mixer`, not
/// `AVAudioPlayer`, for one reason: `AVAudioPlayer.rate` tops out at 2×, and a
/// listening app is judged on 3× and 4×. The time-pitch unit stretches time
/// while holding pitch, so a voice at 4.5× still sounds like the same person.
///
/// Position is read from the *player node*, which counts frames of the source
/// file it has consumed. That number is in 1× file time no matter what the
/// time-pitch rate is — the same clock the speech marks were written against —
/// so highlighting needs no rate compensation anywhere.
@MainActor
final class PrerenderedEngine: SpeechEngine {
    private(set) var timeline = SpeechTimeline.empty

    var onWordIndex: ((Int) -> Void)?
    var onFinish: (() -> Void)?

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let timePitch = AVAudioUnitTimePitch()
    private let renderer = SpeechRenderer()

    private var file: AVAudioFile?
    private var seekFrame: AVAudioFramePosition = 0
    private var ticker: Timer?
    private var lastWordIndex = -1
    /// Bumped on every (re)schedule so a completion callback from a segment we
    /// have already replaced by seeking can be ignored.
    private var generation = 0

    var canSeek: Bool { true }
    private(set) var isPlaying = false

    var duration: TimeInterval {
        guard let file, file.processingFormat.sampleRate > 0 else { return timeline.duration }
        return Double(file.length) / file.processingFormat.sampleRate
    }

    var currentTime: TimeInterval {
        guard let file else { return 0 }
        let sampleRate = file.processingFormat.sampleRate
        guard sampleRate > 0 else { return 0 }
        var frames = seekFrame
        if let nodeTime = player.lastRenderTime, let playerTime = player.playerTime(forNodeTime: nodeTime) {
            frames += playerTime.sampleTime
        }
        return min(duration, max(0, Double(frames) / sampleRate))
    }

    func load(document: Document, voice: AVSpeechSynthesisVoice, progress: @escaping (Double) -> Void) async throws {
        let audioURL = AudioCache.audioURL(documentID: document.id, voiceID: voice.identifier)

        if let cached = AudioCache.cached(documentID: document.id, voiceID: voice.identifier) {
            timeline = cached.timeline
            progress(1)
            try open(cached.audio)
            return
        }

        progress(0)
        let built = try await renderer.render(document: document, voice: voice, to: audioURL, progress: progress)
        AudioCache.store(built, documentID: document.id, voiceID: voice.identifier)
        timeline = built
        try open(audioURL)
    }

    private func open(_ url: URL) throws {
        let file = try AVAudioFile(forReading: url)
        self.file = file

        if engine.attachedNodes.contains(player) == false {
            engine.attach(player)
            engine.attach(timePitch)
        }
        engine.disconnectNodeOutput(player)
        engine.disconnectNodeOutput(timePitch)
        engine.connect(player, to: timePitch, format: file.processingFormat)
        engine.connect(timePitch, to: engine.mainMixerNode, format: file.processingFormat)
        engine.prepare()
        try engine.start()
    }

    func play(fromWord index: Int) {
        schedule(fromWord: index)
        resume()
    }

    func resume() {
        guard file != nil else { return }
        if !engine.isRunning { try? engine.start() }
        if player.isPlaying == false && seekFrame == 0 && lastWordIndex < 0 {
            schedule(fromWord: 0)
        }
        player.play()
        isPlaying = true
        startTicking()
    }

    func pause() {
        player.pause()
        isPlaying = false
        stopTicking()
    }

    func seek(toWord index: Int) {
        let wasPlaying = isPlaying
        schedule(fromWord: index)
        if wasPlaying { resume() } else { emitWord(at: currentTime, force: true) }
    }

    private func schedule(fromWord index: Int) {
        guard let file else { return }
        player.stop()
        generation += 1
        let token = generation

        let sampleRate = file.processingFormat.sampleRate
        let start = timeline.time(forWord: max(0, index))
        seekFrame = min(file.length, AVAudioFramePosition(start * sampleRate))
        let remaining = file.length - seekFrame
        guard remaining > 0 else {
            seekFrame = 0
            onFinish?()
            return
        }
        lastWordIndex = -1
        player.scheduleSegment(
            file,
            startingFrame: seekFrame,
            frameCount: AVAudioFrameCount(remaining),
            at: nil,
            completionCallbackType: .dataPlayedBack
        ) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.generation == token else { return }
                self.isPlaying = false
                self.stopTicking()
                self.onFinish?()
            }
        }
    }

    func setRate(_ rate: Float) {
        timePitch.rate = rate
    }

    func stop() {
        stopTicking()
        player.stop()
        engine.stop()
        isPlaying = false
        file = nil
        renderer.cancel()
    }

    // MARK: - Highlight clock

    /// 20 Hz is comfortably finer than the gap between spoken words even at 4.5×
    /// and cheap enough to run on the main actor.
    private func startTicking() {
        stopTicking()
        let timer = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.emitWord(at: self?.currentTime ?? 0, force: false) }
        }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }

    private func stopTicking() {
        ticker?.invalidate()
        ticker = nil
    }

    private func emitWord(at time: TimeInterval, force: Bool) {
        guard let index = timeline.wordIndex(at: time) else { return }
        guard force || index != lastWordIndex else { return }
        lastWordIndex = index
        onWordIndex?(index)
    }
}
