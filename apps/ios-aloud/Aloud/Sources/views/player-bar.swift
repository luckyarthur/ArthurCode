import SwiftUI

/// Transport controls.
///
/// The scrubber only appears for an engine that can actually seek. A control
/// that cannot do what it looks like it does is worse than no control, and the
/// difference between the two engines shows up right here.
struct PlayerBar: View {
    @Bindable var controller: ReaderController
    @Binding var showingVoices: Bool

    @State private var scrubbing: Double?
    @State private var showingSpeed = false

    var body: some View {
        VStack(spacing: 14) {
            if controller.canSeek {
                scrubber
            } else {
                wordProgress
            }
            controls
            pills
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 8)
        .background(Theme.background)
        .overlay(alignment: .top) {
            Rectangle()
                .fill(Theme.separator)
                .frame(height: 1)
        }
    }

    private var scrubber: some View {
        VStack(spacing: 2) {
            Slider(
                value: Binding(
                    get: { scrubbing ?? controller.progress },
                    set: { scrubbing = $0 }
                ),
                in: 0 ... 1,
                onEditingChanged: { editing in
                    guard !editing, let value = scrubbing else { return }
                    controller.seek(toFraction: value)
                    scrubbing = nil
                }
            )
            .tint(Theme.accent)
            .frame(height: 28)
            .contentShape(Rectangle())

            HStack {
                Text(time(controller.duration * (scrubbing ?? controller.progress)))
                Spacer()
                Text("−" + time(controller.duration * (1 - (scrubbing ?? controller.progress))))
            }
            .font(.caption2.monospacedDigit())
            .foregroundStyle(Theme.textFaint)
        }
    }

    /// Without an audio clock there is still an honest measure of progress:
    /// how many words have gone by.
    private var wordProgress: some View {
        VStack(spacing: 6) {
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.surfaceRaised)
                    Capsule().fill(Theme.accent)
                        .frame(width: geometry.size.width * controller.progress)
                }
            }
            .frame(height: 4)

            HStack {
                Text("\(Int(controller.progress * 100))% read")
                Spacer()
                Text(controller.engineOverride == nil ? "live · no seeking" : "Personal Voice · no seeking")
            }
            .font(.caption2)
            .foregroundStyle(Theme.textFaint)
        }
    }

    private var controls: some View {
        HStack(spacing: 34) {
            Button { controller.skipSentence(-1) } label: {
                Image(systemName: "backward.end.fill").font(.title3)
            }
            .accessibilityLabel("Previous sentence")

            Button { controller.toggle() } label: {
                Image(systemName: controller.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(Theme.wordHighlightText)
                    .frame(width: 62, height: 62)
                    .background(Theme.accent, in: Circle())
            }
            .accessibilityLabel(controller.isPlaying ? "Pause" : "Play")

            Button { controller.skipSentence(1) } label: {
                Image(systemName: "forward.end.fill").font(.title3)
            }
            .accessibilityLabel("Next sentence")
        }
        .foregroundStyle(Theme.text)
    }

    private var pills: some View {
        HStack(spacing: 10) {
            // A sheet rather than a `Menu`: twelve speeds is too many for a
            // menu to show at a glance, and a grid lets 1x and 2x be hit
            // without reading the list.
            Button { showingSpeed = true } label: {
                pill(Speed.label(controller.rate), systemImage: "gauge.with.dots.needle.67percent")
            }
            .sheet(isPresented: $showingSpeed) {
                SpeedSheet(controller: controller)
            }

            Button { showingVoices = true } label: {
                pill(controller.voiceName, systemImage: "person.wave.2")
            }
        }
        .font(.footnote.weight(.medium))
    }

    private func pill(_ title: String, systemImage: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: systemImage)
            Text(title).lineLimit(1)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(Theme.surfaceRaised, in: Capsule())
        .foregroundStyle(Theme.text)
        .contentShape(Capsule())
    }

    private func time(_ seconds: TimeInterval) -> String {
        guard seconds.isFinite, seconds >= 0 else { return "0:00" }
        let total = Int(seconds.rounded())
        return String(format: "%d:%02d", total / 60, total % 60)
    }
}
