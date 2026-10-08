import SwiftUI

/// The journal. Rows draw from `Entry` alone and never wait on the model —
/// `displayTitle` falls back to the first line, so a row is complete the instant
/// it is saved and simply gets better a few seconds later.
struct LibraryView: View {
    @Environment(EntryStore.self) private var store
    @Environment(ModelAvailability.self) private var availability

    @State private var isWriting = false

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 12) {
                    if !availability.status.isAvailable {
                        UnavailableView(status: availability.status, compact: true)
                    }

                    ForEach(store.entries) { entry in
                        NavigationLink(value: entry) {
                            EntryRow(entry: entry)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(16)
            }
            .background(Theme.background)
            .navigationTitle("Margin")
            .navigationDestination(for: Entry.self) { EntryView(entry: $0) }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isWriting = true
                    } label: {
                        Image(systemName: "square.and.pencil")
                    }
                }
            }
            .sheet(isPresented: $isWriting) {
                EditorView()
            }
        }
    }
}

private struct EntryRow: View {
    let entry: Entry

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                if let mood = entry.analysis?.mood {
                    Image(systemName: mood.symbol)
                        .foregroundStyle(Theme.generated)
                        .font(.caption)
                }
                Text(entry.displayTitle)
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                    .lineLimit(1)
                Spacer()
                Text(entry.createdAt, format: .dateTime.day().month(.abbreviated))
                    .font(.caption)
                    .foregroundStyle(Theme.textFaint)
            }

            Text(entry.preview)
                .font(.subheadline)
                .foregroundStyle(Theme.textDim)
                .lineLimit(2)

            if let themes = entry.analysis?.themes, !themes.isEmpty {
                ThemeChips(themes: themes)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .cardBackground()
    }
}

struct ThemeChips: View {
    let themes: [String]

    var body: some View {
        HStack(spacing: 6) {
            ForEach(themes, id: \.self) { theme in
                Text(theme)
                    .font(.caption2)
                    .foregroundStyle(Theme.generated)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(Theme.generatedBackground, in: Capsule())
            }
        }
    }
}
