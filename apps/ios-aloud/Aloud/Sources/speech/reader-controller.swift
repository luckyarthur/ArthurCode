import AVFoundation
import Foundation
import Observation

/// Everything the reader screen binds to, and the only thing that knows an
/// engine exists.
///
/// The split matters: the view highlights word `n` of a timeline and asks to
/// jump to word `m`. It never learns whether those words are coming from a file
/// with speech marks or from a synthesiser callback, which is what lets the two
/// architectures sit behind one screen.
@MainActor
@Observable
final class ReaderController {
    enum State: Equatable {
        case idle
        case preparing(Double)
        case ready
        case failed(String)
    }

    private(set) var state: State = .idle
    private(set) var currentWord: Int?
    private(set) var currentSentence: Int?
    private(set) var isPlaying = false
    /// 0…1 through the document — from the audio clock when there is one, from
    /// the word count when there isn't.
    private(set) var progress: Double = 0
    /// The engine actually running, which is not always the one preferred.
    private(set) var activeEngine: EngineKind = .prerendered
    /// Set when the preference could not be granted, so the UI can say why the
    /// scrubber is missing instead of looking broken.
    private(set) var engineOverride: String?

    let document: Document
    private let settings: Settings
    private let store: DocumentStore
    private var engine: (any SpeechEngine)?
    private var nowPlaying = NowPlaying()
    private var loadTask: Task<Void, Never>?
    private var interruptionObserver: NSObjectProtocol?

    init(document: Document, settings: Settings, store: DocumentStore) {
        self.document = document
        self.settings = settings
        self.store = store
    }

    var timeline: SpeechTimeline { engine?.timeline ?? .empty }
    var canSeek: Bool { engine?.canSeek ?? false }
    var duration: TimeInterval { engine?.duration ?? 0 }
    var currentTime: TimeInterval { engine?.currentTime ?? 0 }
    var rate: Float { settings.rate }

    var voiceName: String { settings.voice(forLanguage: document.languageCode)?.name ?? "No voice" }

    // MARK: - Lifecycle

    func start() {
        guard loadTask == nil else { return }
        AudioSession.activate()
        observeInterruptions()
        loadTask = Task { await prepare() }
    }

    private func prepare() async {
        guard let voice = settings.voice(forLanguage: document.languageCode) else {
            state = .failed(SpeechError.noVoice.localizedDescription)
            return
        }
        let kind = EngineKind.resolved(preference: settings.engineKind, for: voice)
        activeEngine = kind
        engineOverride = kind == settings.engineKind
            ? nil
            : "\(voice.name) can't be recorded to a file, so it plays live."
        let engine: any SpeechEngine = kind == .live ? LiveEngine() : PrerenderedEngine()
        self.engine = engine
        engine.onWordIndex = { [weak self] index in self?.handleWord(index) }
        engine.onFinish = { [weak self] in self?.handleFinish() }

        state = .preparing(0)
        do {
            try await engine.load(document: document, voice: voice) { [weak self] fraction in
                guard let self, case .preparing = self.state else { return }
                self.state = .preparing(fraction)
            }
            engine.setRate(settings.rate)
            state = .ready
            // Pick up where the document was left, which is stored as a
            // character offset precisely so it survives a change of voice.
            if let resume = engine.timeline.wordIndex(atCharacterOffset: document.characterOffset), resume > 0 {
                engine.seek(toWord: resume)
                handleWord(resume)
            }
            nowPlaying.configure(title: document.title, subtitle: voice.name)
            nowPlaying.attach(controller: self)
        } catch is CancellationError {
            state = .idle
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    func teardown() {
        loadTask?.cancel()
        loadTask = nil
        engine?.stop()
        engine = nil
        isPlaying = false
        nowPlaying.clear()
        if let interruptionObserver {
            NotificationCenter.default.removeObserver(interruptionObserver)
        }
        savePosition()
        AudioSession.deactivate()
    }

    // MARK: - Transport

    func toggle() {
        isPlaying ? pause() : play()
    }

    func play() {
        guard case .ready = state, let engine else { return }
        if currentWord == nil {
            engine.play(fromWord: 0)
        } else {
            engine.resume()
        }
        isPlaying = true
        nowPlaying.update(controller: self)
    }

    func pause() {
        engine?.pause()
        isPlaying = false
        savePosition()
        nowPlaying.update(controller: self)
    }

    func seek(toWord index: Int) {
        guard let engine, !engine.timeline.words.isEmpty else { return }
        let clamped = min(max(0, index), engine.timeline.words.count - 1)
        engine.seek(toWord: clamped)
        handleWord(clamped)
        nowPlaying.update(controller: self)
    }

    /// Skip by sentence rather than by a fixed number of seconds. Text has
    /// structure that audio doesn't, and "back one sentence" is the thing a
    /// listener who missed something actually wants.
    func skipSentence(_ delta: Int) {
        guard let engine else { return }
        let word = currentWord ?? 0
        let sentence = engine.timeline.chunkIndex(forWord: word) ?? 0
        let target = min(max(0, sentence + delta), max(0, engine.timeline.chunks.count - 1))
        // Going back from mid-sentence should restart this sentence first.
        let restart = delta < 0 && engine.timeline.chunks.indices.contains(sentence)
            && word > (engine.timeline.chunks[sentence].chunks.first.flatMap { first in
                engine.timeline.words.firstIndex(of: first)
            } ?? 0)
        let chunk = engine.timeline.chunks[restart ? sentence : target]
        guard let first = chunk.chunks.first,
              let index = engine.timeline.words.firstIndex(of: first) else { return }
        seek(toWord: index)
    }

    func seek(toFraction fraction: Double) {
        guard let engine, !engine.timeline.words.isEmpty else { return }
        if engine.canSeek, engine.duration > 0 {
            let time = fraction * engine.duration
            seek(toWord: engine.timeline.wordIndex(at: time) ?? 0)
        } else {
            seek(toWord: Int(fraction * Double(engine.timeline.words.count - 1)))
        }
    }

    func setRate(_ rate: Float) {
        settings.rate = rate
        engine?.setRate(rate)
        nowPlaying.update(controller: self)
    }

    /// A different voice is different audio, so the whole render is redone. The
    /// reading position is a character offset and survives it.
    func changeVoice(to identifier: String) {
        settings.setVoice(identifier, forLanguage: document.languageCode)
        reload()
    }

    func changeEngine(to kind: EngineKind) {
        guard kind != settings.engineKind else { return }
        settings.engineKind = kind
        reload()
    }

    private func reload() {
        savePosition()
        engine?.stop()
        engine = nil
        isPlaying = false
        loadTask?.cancel()
        loadTask = nil
        currentWord = nil
        currentSentence = nil
        start()
    }

    // MARK: - Engine callbacks

    private func handleWord(_ index: Int) {
        currentWord = index
        let sentence = timeline.chunkIndex(forWord: index)
        if sentence != currentSentence {
            currentSentence = sentence
            savePosition()  // sentence boundaries only — a write per word is silly
        }
        if canSeek, duration > 0 {
            progress = min(1, currentTime / duration)
        } else if !timeline.words.isEmpty {
            progress = Double(index) / Double(timeline.words.count)
        }
        nowPlaying.update(controller: self)
    }

    private func handleFinish() {
        isPlaying = false
        progress = 1
        currentWord = timeline.words.isEmpty ? nil : timeline.words.count - 1
        store.updatePosition(document, characterOffset: 0)  // finished — start over next time
        nowPlaying.update(controller: self)
    }

    private func savePosition() {
        guard let word = currentWord, timeline.words.indices.contains(word) else { return }
        store.updatePosition(document, characterOffset: timeline.words[word].start)
    }

    private func observeInterruptions() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
            MainActor.assumeIsolated {
                if type == .began { self?.pause() }
            }
        }
    }
}
