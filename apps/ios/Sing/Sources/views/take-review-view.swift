import SwiftUI

/// Listen back to a take: your voice and the backing track played together,
/// with a slider to balance the two.
struct TakeReviewView: View {
    let take: Take
    var isNew: Bool = true

    @StateObject private var player = TakePlayer()
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var store: TakeStore

    var body: some View {
        ZStack {
            BackdropView()
            VStack(spacing: 26) {
                Capsule()
                    .fill(Palette.surfaceStrong)
                    .frame(width: 38, height: 5)
                    .padding(.top, 10)

                VStack(spacing: 6) {
                    Text(isNew ? "Nice take!" : take.songTitle)
                        .font(.system(size: 24, weight: .bold, design: .rounded))
                        .foregroundStyle(Palette.text)
                    Text(isNew ? take.songTitle : take.createdAt.formatted(date: .abbreviated, time: .shortened))
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundStyle(Palette.textSecondary)
                }

                playbackPanel

                Spacer()

                VStack(spacing: 12) {
                    Button {
                        player.stop()
                        dismiss()
                    } label: {
                        Text(isNew ? "Keep it" : "Done")
                            .font(.system(size: 16, weight: .bold, design: .rounded))
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity)
                            .frame(height: 52)
                            .background(Palette.accentGradient, in: Capsule())
                    }
                    .buttonStyle(.plain)

                    Button(role: .destructive) {
                        player.stop()
                        store.delete(take)
                        dismiss()
                    } label: {
                        Text("Delete take")
                            .font(.system(size: 15, weight: .semibold, design: .rounded))
                            .foregroundStyle(Palette.textSecondary)
                            .frame(maxWidth: .infinity)
                            .frame(height: 44)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 26)
            .padding(.bottom, 22)
        }
        .preferredColorScheme(.dark)
        .onAppear { player.load(take) }
        .onDisappear { player.stop() }
    }

    private var playbackPanel: some View {
        VStack(spacing: 20) {
            Button {
                player.toggle()
            } label: {
                ZStack {
                    Circle()
                        .fill(Palette.accentGradient)
                        .frame(width: 74, height: 74)
                        .shadow(color: Palette.accent.opacity(0.4), radius: 16, y: 6)
                    Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 26, weight: .bold))
                        .foregroundStyle(.white)
                }
            }
            .buttonStyle(.plain)

            VStack(spacing: 6) {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Palette.surfaceStrong)
                        Capsule()
                            .fill(Palette.accent)
                            .frame(width: max(geo.size.width * player.progress, 3))
                    }
                }
                .frame(height: 5)

                HStack {
                    Text(clockLabel(player.time))
                    Spacer()
                    Text(clockLabel(player.duration))
                }
                .font(.system(size: 11, weight: .medium, design: .monospaced))
                .foregroundStyle(Palette.textFaint)
            }

            VStack(spacing: 8) {
                HStack {
                    Label("Music", systemImage: "music.note")
                    Spacer()
                    Label("Voice", systemImage: "mic.fill")
                }
                .font(.system(size: 11, weight: .semibold, design: .rounded))
                .foregroundStyle(Palette.textSecondary)

                Slider(value: $player.balance, in: 0...1)
                    .tint(Palette.accent)
            }
        }
        .padding(22)
        .card()
    }
}
