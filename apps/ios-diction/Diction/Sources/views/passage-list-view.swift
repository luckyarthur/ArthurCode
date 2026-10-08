import SwiftUI

/// The passage list. Rows never wait on the model — a passage is readable the
/// moment it exists, and normalisation only changes how well.
struct PassageListView: View {
    @Environment(PassageStore.self) private var store
    @Environment(ModelAvailability.self) private var availability

    @State private var isComposing = false

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 12) {
                    if !availability.status.isAvailable {
                        UnavailableView(status: availability.status, compact: true)
                    }

                    ForEach(store.passages) { passage in
                        NavigationLink(value: passage) {
                            PassageRow(passage: passage)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(16)
            }
            .background(Theme.background)
            .navigationTitle("Diction")
            .navigationDestination(for: Passage.self) { PassageView(passage: $0) }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { isComposing = true } label: {
                        Image(systemName: "square.and.pencil")
                    }
                }
            }
            .sheet(isPresented: $isComposing) { ComposeSheet() }
        }
    }
}

private struct PassageRow: View {
    let passage: Passage

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(passage.title)
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                    .lineLimit(1)
                Spacer()
                if passage.isNormalised {
                    Text("\(passage.substitutions.count)")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(Theme.substituted)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(Theme.substitutedBackground, in: Capsule())
                }
            }

            Text(passage.preview)
                .font(.subheadline)
                .foregroundStyle(Theme.textDim)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .cardBackground()
    }
}

/// Paste anything. The samples exist to make a first launch interesting; this is
/// how you test the thing on text that matters to you.
private struct ComposeSheet: View {
    @Environment(PassageStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var text = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        NavigationStack {
            TextEditor(text: $text)
                .focused($isFocused)
                .font(.body)
                .foregroundStyle(Theme.text)
                .scrollContentBackground(.hidden)
                .background(Theme.background)
                .padding(.horizontal, 12)
                .navigationTitle("New passage")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Add") { add() }
                            .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                .onAppear { isFocused = true }
        }
    }

    private func add() {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let firstLine = trimmed.split(separator: "\n").first.map(String.init) ?? "Untitled"
        store.add(Passage(title: String(firstLine.prefix(50)), text: trimmed))
        dismiss()
    }
}
