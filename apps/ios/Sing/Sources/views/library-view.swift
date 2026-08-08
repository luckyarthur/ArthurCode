import SwiftUI

/// The song list — the app's home screen.
struct LibraryView: View {
    @EnvironmentObject private var store: TakeStore
    @State private var selectedSong: Song?

    var body: some View {
        ZStack {
            BackdropView()
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Pick something to sing")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundStyle(Palette.textSecondary)
                        .padding(.horizontal, 20)

                    ForEach(SongLibrary.all) { song in
                        Button {
                            selectedSong = song
                        } label: {
                            SongCard(song: song, takeCount: store.takes(forSong: song.id).count)
                        }
                        .buttonStyle(.plain)
                        .padding(.horizontal, 20)
                    }
                }
                .padding(.top, 4)
                .padding(.bottom, 30)
            }
        }
        .navigationTitle("Sing")
        .navigationBarTitleDisplayMode(.large)
        .fullScreenCover(item: $selectedSong) { song in
            SingView(song: song)
        }
    }
}

private struct SongCard: View {
    let song: Song
    let takeCount: Int

    var body: some View {
        HStack(spacing: 16) {
            ZStack {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .fill(Palette.accentGradient)
                    .frame(width: 62, height: 62)
                Image(systemName: "music.mic")
                    .font(.system(size: 24, weight: .medium))
                    .foregroundStyle(.white)
            }

            VStack(alignment: .leading, spacing: 4) {
                Text(song.title)
                    .font(.system(size: 17, weight: .bold, design: .rounded))
                    .foregroundStyle(Palette.text)
                    .lineLimit(1)
                Text(song.artist)
                    .font(.system(size: 13, weight: .medium, design: .rounded))
                    .foregroundStyle(Palette.textSecondary)
                    .lineLimit(1)
                HStack(spacing: 8) {
                    Text(song.mood)
                    Text("·")
                    Text(clockLabel(song.duration))
                    if takeCount > 0 {
                        Text("·")
                        Label("\(takeCount)", systemImage: "waveform")
                            .foregroundStyle(Palette.accent)
                    }
                }
                .font(.system(size: 11, weight: .medium, design: .rounded))
                .foregroundStyle(Palette.textFaint)
                .lineLimit(1)
            }

            Spacer(minLength: 0)

            Image(systemName: "chevron.right")
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(Palette.textFaint)
        }
        .padding(16)
        .card()
    }
}
