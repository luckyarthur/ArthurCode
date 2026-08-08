import AVFoundation
import Foundation

/// Drives one karaoke run: the backing track, the optional mic recording kept in
/// sync with it, and the playhead the lyrics follow.
///
/// Player and recorder are started at a shared future point on the audio device
/// clock (`deviceCurrentTime`), so the saved vocal lines up with the backing
/// track when the take is played back.
final class KaraokeEngine: NSObject, ObservableObject {
    enum Phase: Equatable {
        case idle, playing, paused, finished
    }

    enum MicStatus: Equatable {
        case unknown, granted, denied
    }

    @Published private(set) var phase: Phase = .idle
    @Published private(set) var time: Double = 0
    @Published private(set) var isRecording = false
    @Published private(set) var level: Double = 0
    @Published private(set) var micStatus: MicStatus = .unknown
    /// Set when a recorded run finishes, so the screen can offer a listen-back.
    @Published var finishedTake: Take?

    private(set) var song: Song?
    private var backing: AVAudioPlayer?
    private var recorder: AVAudioRecorder?
    private var ticker: Timer?
    private var pendingRecording: (url: URL, fileName: String)?

    private let leadIn: TimeInterval = 0.35

    var duration: Double { backing?.duration ?? song?.duration ?? 0 }
    var progress: Double { duration > 0 ? min(time / duration, 1) : 0 }
    var isActive: Bool { phase == .playing || phase == .paused }

    // MARK: - Loading

    func load(_ song: Song) {
        guard self.song?.id != song.id else { return }
        teardown()
        self.song = song
        guard let url = song.audioURL else { return }
        backing = try? AVAudioPlayer(contentsOf: url)
        backing?.delegate = self
        backing?.prepareToPlay()
    }

    // MARK: - Transport

    /// Starts the song. With `recording` the mic is armed too, asking for
    /// permission the first time.
    func start(recording: Bool) {
        guard recording else {
            begin(recording: false)
            return
        }
        requestMicPermission { [weak self] granted in
            guard let self else { return }
            self.micStatus = granted ? .granted : .denied
            self.begin(recording: granted)
        }
    }

    func pause() {
        guard phase == .playing, !isRecording else { return }
        backing?.pause()
        phase = .paused
        stopTicker()
    }

    func resume() {
        guard phase == .paused else { return }
        backing?.play()
        phase = .playing
        startTicker()
    }

    func restart() {
        let wasRecording = isRecording
        finish(save: false)
        start(recording: wasRecording)
    }

    /// Ends the run. A recorded run is saved as a take unless `save` is false.
    func finish(save: Bool = true) {
        stopTicker()
        backing?.stop()
        backing?.currentTime = 0

        if let recorder {
            let recordedFor = max(time, 0)
            recorder.stop()
            self.recorder = nil
            if save, let pending = pendingRecording, let song, recordedFor > 1 {
                let take = Take(id: UUID(),
                                songID: song.id,
                                songTitle: song.title,
                                createdAt: Date(),
                                duration: recordedFor,
                                fileName: pending.fileName)
                TakeStore.shared.add(take)
                finishedTake = take
            } else if let pending = pendingRecording {
                try? FileManager.default.removeItem(at: pending.url)
            }
        }

        pendingRecording = nil
        isRecording = false
        level = 0
        time = 0
        phase = .finished
        deactivateSession()
    }

    /// Practice-mode scrubbing; disabled while the mic is live so a take can't
    /// drift out of sync with what was recorded.
    func seek(to seconds: Double) {
        guard !isRecording, let backing else { return }
        let target = min(max(seconds, 0), max(backing.duration - 0.1, 0))
        backing.currentTime = target
        time = target
    }

    func teardown() {
        stopTicker()
        backing?.stop()
        backing = nil
        recorder?.stop()
        recorder = nil
        pendingRecording = nil
        isRecording = false
        phase = .idle
        time = 0
        level = 0
        deactivateSession()
    }

    // MARK: - Internals

    private func begin(recording: Bool) {
        guard let backing else { return }
        configureSession(recording: recording)
        backing.currentTime = 0
        time = 0
        finishedTake = nil

        if recording {
            let target = TakeStore.shared.makeRecordingTarget()
            let settings: [String: Any] = [
                AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
                AVSampleRateKey: 44_100.0,
                AVNumberOfChannelsKey: 1,
                AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
            ]
            recorder = try? AVAudioRecorder(url: target.url, settings: settings)
            recorder?.isMeteringEnabled = true
            recorder?.prepareToRecord()
            pendingRecording = target
        }

        let startAt = backing.deviceCurrentTime + leadIn
        recorder?.record(atTime: startAt)
        backing.play(atTime: startAt)

        isRecording = recording && recorder != nil
        phase = .playing
        startTicker()
    }

    private func startTicker() {
        stopTicker()
        let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self] _ in
            self?.tick()
        }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }

    private func stopTicker() {
        ticker?.invalidate()
        ticker = nil
    }

    private func tick() {
        guard let backing else { return }
        time = backing.currentTime
        guard let recorder, recorder.isRecording else { return }
        recorder.updateMeters()
        let db = Double(recorder.averagePower(forChannel: 0))
        let normalized = pow(10, db / 40)  // -40 dB floor, gentle curve
        level += (min(max(normalized, 0), 1) - level) * 0.25
    }

    private func configureSession(recording: Bool) {
        let session = AVAudioSession.sharedInstance()
        do {
            if recording {
                try session.setCategory(.playAndRecord, mode: .default,
                                        options: [.defaultToSpeaker, .allowBluetoothA2DP])
            } else {
                try session.setCategory(.playback, mode: .default)
            }
            try session.setActive(true)
        } catch {
            NSLog("Sing: audio session setup failed — \(error.localizedDescription)")
        }
    }

    private func deactivateSession() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func requestMicPermission(_ completion: @escaping (Bool) -> Void) {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            completion(true)
        case .denied:
            completion(false)
        default:
            AVAudioApplication.requestRecordPermission { granted in
                DispatchQueue.main.async { completion(granted) }
            }
        }
    }
}

extension KaraokeEngine: AVAudioPlayerDelegate {
    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in
            self?.finish()
        }
    }
}
