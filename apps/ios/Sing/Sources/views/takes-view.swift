import SwiftUI

/// Everything you've recorded, newest first.
struct TakesView: View {
    @EnvironmentObject private var store: TakeStore
    @State private var selected: Take?

    var body: some View {
        ZStack {
            BackdropView()
            if store.takes.isEmpty {
                emptyState
            } else {
                ScrollView {
                    VStack(spacing: 12) {
                        ForEach(store.takes) { take in
                            Button {
                                selected = take
                            } label: {
                                TakeRow(take: take)
                            }
                            .buttonStyle(.plain)
                            .contextMenu {
                                Button(role: .destructive) {
                                    store.delete(take)
                                } label: {
                                    Label("Delete", systemImage: "trash")
                                }
                            }
                        }
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 8)
                    .padding(.bottom, 30)
                }
            }
        }
        .navigationTitle("Your takes")
        .navigationBarTitleDisplayMode(.large)
        .sheet(item: $selected) { take in
            TakeReviewView(take: take, isNew: false)
        }
    }

    private var emptyState: some View {
        VStack(spacing: 12) {
            Image(systemName: "waveform")
                .font(.system(size: 38, weight: .light))
                .foregroundStyle(Palette.accent)
            Text("No takes yet")
                .font(.system(size: 19, weight: .bold, design: .rounded))
                .foregroundStyle(Palette.text)
            Text("Pick a song, hit the mic, and your recording lands here.")
                .font(.system(size: 14, weight: .medium, design: .rounded))
                .foregroundStyle(Palette.textSecondary)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 46)
    }
}

private struct TakeRow: View {
    let take: Take

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                Circle()
                    .fill(Palette.accentGradient.opacity(0.9))
                    .frame(width: 44, height: 44)
                Image(systemName: "play.fill")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(.white)
            }

            VStack(alignment: .leading, spacing: 3) {
                Text(take.songTitle)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .foregroundStyle(Palette.text)
                Text(take.createdAt.formatted(date: .abbreviated, time: .shortened))
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(Palette.textSecondary)
            }

            Spacer()

            Text(clockLabel(take.duration))
                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                .foregroundStyle(Palette.textFaint)
        }
        .padding(14)
        .card(cornerRadius: 20)
    }
}
