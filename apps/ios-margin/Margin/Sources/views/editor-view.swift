import SwiftUI

/// Writing an entry. Nothing on this screen knows the model exists — the point
/// of a journal is the page, and a blinking "AI is ready" affordance while
/// somebody is trying to think is the fastest way to make the page unusable.
struct EditorView: View {
    @Environment(EntryStore.self) private var store
    @Environment(Settings.self) private var settings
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
                .navigationTitle("New entry")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") { save() }
                            .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                .onAppear { isFocused = true }
        }
    }

    private func save() {
        store.add(Entry(text: text.trimmingCharacters(in: .whitespacesAndNewlines)))
        dismiss()
    }
}
