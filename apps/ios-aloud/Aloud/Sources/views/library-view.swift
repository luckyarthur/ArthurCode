import SwiftUI

/// The library. Everything that has been imported, most recent first, each row
/// showing how far through it the listener got.
struct LibraryView: View {
    @Environment(DocumentStore.self) private var store
    @State private var importing = false

    var body: some View {
        NavigationStack {
            ZStack {
                Theme.background.ignoresSafeArea()

                if store.documents.isEmpty {
                    EmptyLibrary { importing = true }
                } else {
                    list
                }
            }
            .navigationTitle("Aloud")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { importing = true } label: {
                        Image(systemName: "plus")
                    }
                    .tint(Theme.accent)
                }
            }
            .sheet(isPresented: $importing) {
                ImportSheet()
            }
            .toolbarBackground(Theme.background, for: .navigationBar)
        }
    }

    /// A `ScrollView` rather than a `List`: the rows are cards with their own
    /// chevron, and `List` insists on drawing its own disclosure indicator over
    /// them. Deletion moves to a context menu, which is the trade.
    private var list: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                ForEach(store.documents) { document in
                    NavigationLink(value: document) {
                        DocumentRow(document: document)
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button(role: .destructive) {
                            store.remove(document)
                        } label: {
                            Label("Delete", systemImage: "trash")
                        }
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .navigationDestination(for: Document.self) { document in
            ReaderView(document: document)
        }
    }
}

private struct DocumentRow: View {
    let document: Document

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                Circle().stroke(Theme.surfaceRaised, lineWidth: 3)
                Circle()
                    .trim(from: 0, to: document.progress)
                    .stroke(Theme.accent, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Image(systemName: document.source.symbol)
                    .font(.system(size: 15))
                    .foregroundStyle(Theme.textDim)
            }
            .frame(width: 44, height: 44)

            VStack(alignment: .leading, spacing: 4) {
                Text(document.title)
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                    .lineLimit(2)

                Text(document.preview)
                    .font(.caption)
                    .foregroundStyle(Theme.textFaint)
                    .lineLimit(2)

                HStack(spacing: 6) {
                    Text(document.source.label)
                    Text("·")
                    Text("\(document.wordCount) words")
                    Text("·")
                    Text("\(document.estimatedMinutes) min")
                    if document.progress > 0.01 {
                        Text("·")
                        Text("\(Int(document.progress * 100))%")
                            .foregroundStyle(Theme.accent)
                    }
                }
                .font(.caption2)
                .foregroundStyle(Theme.textFaint)
            }

            Spacer(minLength: 0)

            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(Theme.textFaint)
        }
        .padding(14)
        .cardBackground()
    }
}

private struct EmptyLibrary: View {
    let addTapped: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "headphones")
                .font(.system(size: 40))
                .foregroundStyle(Theme.accent)
            Text("Nothing to listen to yet")
                .font(.headline)
                .foregroundStyle(Theme.text)
            Text("Paste some text, add a link, open a PDF, or photograph a page.")
                .font(.subheadline)
                .foregroundStyle(Theme.textDim)
                .multilineTextAlignment(.center)
            Button("Add something", action: addTapped)
                .buttonStyle(.borderedProminent)
                .tint(Theme.accent)
                .padding(.top, 4)
        }
        .padding(40)
    }
}
