import SwiftUI

/// The reflection, and the conversation after it.
///
/// One `ReflectionWriter` per entry, created here and prepared in `.task`, so
/// the session — and therefore the transcript — lives exactly as long as the
/// screen. Hoisting it to the app would give you one conversation shared across
/// every entry, which is both wrong and the fastest route to a context overflow.
struct ReflectionView: View {
    let entry: Entry

    @Environment(EntryStore.self) private var store
    @Environment(Settings.self) private var settings

    @State private var writer = ReflectionWriter()
    @State private var question = ""
    @State private var turns: [TranscriptStore.DisplayTurn] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            header

            if let reflection = entry.reflection, writer.text.isEmpty, !writer.isStreaming {
                ReflectionText(text: reflection)
            } else if !writer.text.isEmpty {
                ReflectionText(text: writer.text)
            }

            if writer.isStreaming && writer.text.isEmpty {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Thinking").font(.caption).foregroundStyle(Theme.textDim)
                }
            }

            if writer.consultedPastEntries {
                Label("Read earlier entries to write this", systemImage: "text.magnifyingglass")
                    .font(.caption2)
                    .foregroundStyle(Theme.textFaint)
            }

            if let failure = writer.failure, !failure.isHandledAutomatically {
                FailureNote(failure: failure) {
                    Task { await reflect() }
                }
            }

            if hasReflection {
                followUp
            }
        }
        .task { await prepareAndReflect() }
        .onDisappear {
            writer.persistTranscript()
            store.attach(conversationID: writer.conversationID, to: entry)
        }
    }

    private var hasReflection: Bool {
        entry.reflection != nil || !writer.text.isEmpty
    }

    private var header: some View {
        HStack {
            Text("In the margin")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.generated)
            Spacer()
            if hasReflection && !writer.isStreaming {
                Button {
                    Task { await reflect() }
                } label: {
                    Image(systemName: "arrow.clockwise").font(.caption)
                }
                .foregroundStyle(Theme.textFaint)
            }
        }
    }

    // MARK: - Follow-up

    private var followUp: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(turns) { turn in
                TurnRow(turn: turn)
            }

            HStack(spacing: 8) {
                TextField("Ask about this entry", text: $question, axis: .vertical)
                    .textFieldStyle(.plain)
                    .font(.subheadline)
                    .foregroundStyle(Theme.text)
                    .padding(10)
                    .background(Theme.surfaceRaised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

                Button {
                    Task { await send() }
                } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.title2)
                }
                .foregroundStyle(question.isEmpty ? Theme.textFaint : Theme.accent)
                .disabled(question.isEmpty || writer.isStreaming)
            }
        }
    }

    // MARK: - Actions

    private func prepareAndReflect() async {
        writer.restore(entry: entry, corpus: store.others(than: entry), settings: settings)
        refreshTurns()
        guard entry.reflection == nil else { return }
        await reflect()
    }

    private func reflect() async {
        guard let text = await writer.reflect(on: entry) else { return }
        store.attach(reflection: text, to: entry)
        refreshTurns()
    }

    private func send() async {
        let text = question
        question = ""
        await writer.ask(text)
        refreshTurns()
    }

    /// Rebuilt from the transcript rather than accumulated in a local array, so
    /// what the user sees is what the model will actually be re-sent next turn.
    /// Two lists that are supposed to agree eventually do not.
    private func refreshTurns() {
        turns = writer.displayTurns()
    }
}

private struct ReflectionText: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.callout)
            .foregroundStyle(Theme.text)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Theme.generatedBackground, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }
}

private struct TurnRow: View {
    let turn: TranscriptStore.DisplayTurn

    var body: some View {
        switch turn.kind {
        case .user:
            Text(turn.text)
                .font(.subheadline)
                .foregroundStyle(Theme.text)
                .padding(10)
                .background(Theme.surfaceRaised, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .frame(maxWidth: .infinity, alignment: .trailing)
        case .model:
            Text(turn.text)
                .font(.subheadline)
                .foregroundStyle(Theme.text)
                .frame(maxWidth: .infinity, alignment: .leading)
        case .toolUse:
            Label(turn.text, systemImage: "text.magnifyingglass")
                .font(.caption2)
                .foregroundStyle(Theme.textFaint)
        }
    }
}
