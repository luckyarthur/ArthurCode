import AVFoundation
import Foundation

/// Plays a saved take: the recorded vocal and the song's backing track started
/// together, with a balance control between the two.
final class TakePlayer: NSObject, ObservableObject {
    @Published private(set) var isPlaying = false
    @Published private(set) var time: Double = 0
    @Published private(set) var take: Take?
    /// 0 = backing track only, 1 = voice only, 0.5 = both at full.
    @Published var balance: Double = 0.5 {
        didSet { applyBalance() }
    }

    private var voice: AVAudioPlayer?
    private var music: AVAudioPlayer?
    private var ticker: Timer?

    var duration: Double { voice?.duration ?? take?.duration ?? 0 }
    var progress: Double { duration > 0 ? min(time / duration, 1) : 0 }

    func load(_ take: Take) {
        guard self.take?.id != take.id else { return }
        stop()
        self.take = take
        voice = try? AVAudioPlayer(contentsOf: take.url)
        voice?.delegate = self
        voice?.prepareToPlay()
        if let url = take.song?.audioURL {
            music = try? AVAudioPlayer(contentsOf: url)
            music?.prepareToPlay()
        } else {
            music = nil
        }
        applyBalance()
    }

    func toggle() {
        isPlaying ? pause() : play()
    }

    func play() {
        guard let voice else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
        try? AVAudioSession.sharedInstance().setActive(true)
        let startAt = voice.deviceCurrentTime + 0.2
        music?.currentTime = voice.currentTime
        voice.play(atTime: startAt)
        music?.play(atTime: startAt)
        isPlaying = true
        startTicker()
    }

    func pause() {
        voice?.pause()
        music?.pause()
        isPlaying = false
        stopTicker()
    }

    func stop() {
        voice?.stop()
        music?.stop()
        voice?.currentTime = 0
        music?.currentTime = 0
        isPlaying = false
        time = 0
        stopTicker()
    }

    private func applyBalance() {
        // Both sit at full volume in the middle and fade out towards the edges.
        music?.volume = Float(min(1, 2 * (1 - balance)))
        voice?.volume = Float(min(1, 2 * balance))
    }

    private func startTicker() {
        stopTicker()
        let timer = Timer(timeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in
            guard let self, let voice = self.voice else { return }
            self.time = voice.currentTime
        }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }

    private func stopTicker() {
        ticker?.invalidate()
        ticker = nil
    }
}

extension TakePlayer: AVAudioPlayerDelegate {
    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in
            self?.stop()
        }
    }
}
