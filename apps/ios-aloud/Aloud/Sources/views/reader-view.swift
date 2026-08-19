import SwiftUI

/// The listening screen: text on top, transport underneath.
struct ReaderView: View {
    let document: Document

    @Environment(Settings.self) private var settings
    @Environment(DocumentStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var controller: ReaderController?
    @State private var showingVoices = false
    @State private var showingSettings = false

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()

            if let controller {
                content(controller)
            }
        }
        .navigationTitle(document.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showingSettings = true
                } label: {
                    Image(systemName: "textformat.size")
                }
                .tint(Theme.text)
            }
        }
        .onAppear {
            if controller == nil {
                let controller = ReaderController(document: document, settings: settings, store: store)
                self.controller = controller
                controller.start()
            }
        }
        .onDisappear { controller?.teardown() }
        .sheet(isPresented: $showingVoices) {
            if let controller {
                VoiceSheet(controller: controller)
            }
        }
        .sheet(isPresented: $showingSettings) {
            if let controller {
                ReaderSettingsSheet(controller: controller)
            }
        }
    }

    @ViewBuilder
    private func content(_ controller: ReaderController) -> some View {
        switch controller.state {
        case .idle, .preparing:
            PreparingView(state: controller.state, document: document, engine: settings.engineKind)
        case .failed(let message):
            FailureView(message: message) {
                self.controller?.teardown()
                self.controller = nil
            }
        case .ready:
            VStack(spacing: 0) {
                ReaderTextView(
                    text: document.text,
                    wordRange: wordRange(controller),
                    sentenceRange: sentenceRange(controller),
                    fontSize: settings.fontSize,
                    autoScroll: settings.autoScroll && controller.isPlaying,
                    onTapCharacter: { offset in
                        guard let index = controller.timeline.wordIndex(atCharacterOffset: offset) else { return }
                        controller.seek(toWord: index)
                    }
                )
                .accessibilityLabel(document.title)
            }
            // `safeAreaInset`, not `overlay`: an overlay sits *on top* of the
            // text view, so its controls overlap each other's hit areas and the
            // text scrolls underneath. As an inset the bar owns its own space,
            // the text view is inset by exactly the bar's height, and every
            // control is hit-testable where it is drawn.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                PlayerBar(controller: controller, showingVoices: $showingVoices)
            }
        }
    }

    private func wordRange(_ controller: ReaderController) -> NSRange? {
        guard let index = controller.currentWord,
              controller.timeline.words.indices.contains(index) else { return nil }
        return controller.timeline.words[index].range
    }

    private func sentenceRange(_ controller: ReaderController) -> NSRange? {
        guard let index = controller.currentSentence,
              controller.timeline.chunks.indices.contains(index) else { return nil }
        return controller.timeline.chunks[index].range
    }
}

/// The wait, which only the rendered engine has. It is shown honestly — with the
/// reason and a real percentage — because a spinner with no explanation is what
/// makes people think the app has hung.
private struct PreparingView: View {
    let state: ReaderController.State
    let document: Document
    let engine: EngineKind

    private var fraction: Double {
        if case .preparing(let value) = state { return value }
        return 0
    }

    var body: some View {
        VStack(spacing: 22) {
            ZStack {
                Circle()
                    .stroke(Theme.surfaceRaised, lineWidth: 6)
                Circle()
                    .trim(from: 0, to: max(0.03, fraction))
                    .stroke(Theme.accent, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.easeOut(duration: 0.25), value: fraction)
                Text("\(Int(fraction * 100))%")
                    .font(.system(.headline, design: .rounded).monospacedDigit())
                    .foregroundStyle(Theme.text)
            }
            .frame(width: 96, height: 96)

            VStack(spacing: 6) {
                Text("Rendering audio")
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                Text("Synthesising \(document.wordCount) words and recording where each one lands.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.textDim)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, 44)
        }
    }
}

private struct FailureView: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "waveform.slash")
                .font(.system(size: 34))
                .foregroundStyle(Theme.danger)
            Text(message)
                .font(.subheadline)
                .foregroundStyle(Theme.textDim)
                .multilineTextAlignment(.center)
            Button("Try again", action: retry)
                .buttonStyle(.borderedProminent)
                .tint(Theme.accent)
        }
        .padding(40)
    }
}
