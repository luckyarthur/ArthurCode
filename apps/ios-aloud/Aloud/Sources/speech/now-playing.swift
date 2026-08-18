import AVFoundation
import Foundation
import MediaPlayer

/// Lock screen, Control Centre and headphone buttons.
///
/// Only the rendered engine can honestly fill in `elapsed` and `duration`; the
/// live one reports a position it cannot seek to, so its info is left without a
/// timeline rather than showing a scrubber that would lie.
@MainActor
final class NowPlaying {
    private var info: [String: Any] = [:]
    private var configured = false

    func configure(title: String, subtitle: String) {
        info[MPMediaItemPropertyTitle] = title
        info[MPMediaItemPropertyArtist] = subtitle
        info[MPNowPlayingInfoPropertyMediaType] = MPNowPlayingInfoMediaType.audio.rawValue
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    func attach(controller: ReaderController) {
        guard !configured else { return }
        configured = true
        let center = MPRemoteCommandCenter.shared()

        center.playCommand.addTarget { [weak controller] _ in
            controller?.play()
            return .success
        }
        center.pauseCommand.addTarget { [weak controller] _ in
            controller?.pause()
            return .success
        }
        center.togglePlayPauseCommand.addTarget { [weak controller] _ in
            controller?.toggle()
            return .success
        }
        center.nextTrackCommand.addTarget { [weak controller] _ in
            controller?.skipSentence(1)
            return .success
        }
        center.previousTrackCommand.addTarget { [weak controller] _ in
            controller?.skipSentence(-1)
            return .success
        }
        center.changePlaybackPositionCommand.isEnabled = controller.canSeek
        center.changePlaybackPositionCommand.addTarget { [weak controller] event in
            guard let controller, let event = event as? MPChangePlaybackPositionCommandEvent,
                  controller.duration > 0 else { return .commandFailed }
            controller.seek(toFraction: event.positionTime / controller.duration)
            return .success
        }
    }

    func update(controller: ReaderController) {
        if controller.canSeek, controller.duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = controller.duration
            info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = controller.currentTime
        }
        info[MPNowPlayingInfoPropertyPlaybackRate] = controller.isPlaying ? Double(controller.rate) : 0
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    func clear() {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        let center = MPRemoteCommandCenter.shared()
        for command in [
            center.playCommand, center.pauseCommand, center.togglePlayPauseCommand,
            center.nextTrackCommand, center.previousTrackCommand, center.changePlaybackPositionCommand,
        ] {
            command.removeTarget(nil)
        }
        configured = false
    }
}
