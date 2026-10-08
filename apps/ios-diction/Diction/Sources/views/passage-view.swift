import AVFoundation
import SwiftUI
import UIKit

/// The workbench.
///
/// One passage, two ways to hear it, and the model's working shown underneath.
/// The A/B is the point of the screen: **Read as written** hands `Speaker` an
/// `Alignment.identity`, **Read as directed** hands it the real one. Identical
/// code path, identical highlighting — the only difference is which string got
/// synthesised, which is exactly the claim the app is making.
struct PassageView: View {
    let passage: Passage

    @Environment(PassageStore.self) private var store
    @Environment(ModelAvailability.self) private var availability
    @Environment(Settings.self) private var settings

    @State private var normaliser = Normaliser()
    @State private var speaker = Speaker()
    @State private var isInspecting = false

    private var current: Passage {
        store.passages.first { $0.id == passage.id } ?? passage
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(rendered)
                    .font(.system(size: 19))
                    .lineSpacing(6)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)

                controls

                if availability.status.isAvailable {
                    workings
                } else {
                    UnavailableView(status: availability.status, compact: true)
                }
            }
            .padding(20)
        }
        .background(Theme.background)
        .navigationTitle(current.title)
        .navigationBarTitleDisplayMode(.inline)
        .onDisappear { speaker.stop() }
        .task { await normaliseIfNeeded() }
        .sheet(isPresented: $isInspecting) {
            SubstitutionInspector(passage: current)
        }
    }

    // MARK: - Text

    /// Two overlays on the user's own text: a tint under everything the model
    /// rewrote, and a solid highlight on the word being spoken.
    ///
    /// Both are drawn in **original** coordinates. The spoken highlight arrives
    /// from `Speaker` already mapped, so this view never sees the rewritten
    /// string at all — which is the whole architectural claim, visible as an
    /// absence.
    ///
    /// Rebuilding an `AttributedString` on every word is fine for a passage and
    /// would not be for a book; Aloud uses a `UITextView` and mutates ranges in
    /// place for exactly that reason. A workbench can afford the simple version.
    private var rendered: AttributedString {
        var attributed = AttributedString(current.text)

        for span in current.alignment.spans where span.isSubstitution {
            let nsRange = NSRange(location: span.original.lowerBound, length: span.original.count)
            if let range = Range(nsRange, in: current.text),
               let target = Range(range, in: attributed) {
                attributed[target].backgroundColor = Theme.substitutedBackground
                // `underlineStyle` and `underlineColor` resolve to the UIKit
                // attribute scope, not the SwiftUI one, so this takes a UIColor
                // while `backgroundColor` two lines up takes a SwiftUI Color.
                attributed[target].underlineStyle = .single
                attributed[target].underlineColor = UIColor(Theme.substituted)
            }
        }

        if let highlighted = speaker.highlighted,
           let range = Range(highlighted, in: current.text),
           let target = Range(range, in: attributed) {
            attributed[target].backgroundColor = Theme.spoken
            attributed[target].foregroundColor = Theme.spokenText
        }

        return attributed
    }

    // MARK: - Controls

    private var controls: some View {
        HStack(spacing: 10) {
            if speaker.isSpeaking {
                Button { speaker.stop() } label: {
                    Label("Stop", systemImage: "stop.fill")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
            } else {
                Button {
                    speaker.speak(.identity(for: current.text), voice: voice, rate: settings.rate)
                } label: {
                    Label("As written", systemImage: "text.alignleft")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)

                Button {
                    speaker.speak(current.alignment, voice: voice, rate: settings.rate)
                } label: {
                    Label("As directed", systemImage: "waveform")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!current.isNormalised)
            }
        }
        .controlSize(.large)
    }

    private var voice: AVSpeechSynthesisVoice? {
        VoiceCatalog.voice(withIdentifier: settings.voiceIdentifier)
    }

    // MARK: - The model's working

    @ViewBuilder
    private var workings: some View {
        if let progress = normaliser.progress, normaliser.isRunning {
            VStack(alignment: .leading, spacing: 6) {
                ProgressView(value: Double(progress.done), total: Double(progress.total))
                    .tint(Theme.accent)
                Text(progress.total > 1
                     ? "Working out pronunciation — section \(progress.done + 1) of \(progress.total)"
                     : "Working out pronunciation")
                    .font(.caption)
                    .foregroundStyle(Theme.textDim)
            }
        } else if current.isNormalised {
            Button { isInspecting = true } label: {
                HStack {
                    Text(summary)
                        .font(.subheadline)
                        .foregroundStyle(Theme.textDim)
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption)
                        .foregroundStyle(Theme.textFaint)
                }
                .padding(14)
                .cardBackground()
            }
            .buttonStyle(.plain)
        } else if let failure = normaliser.failure {
            FailureNote(failure: failure) {
                Task { await normalise() }
            }
        } else {
            Button("Work out how to read this") {
                Task { await normalise() }
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.accent)
        }
    }

    private var summary: String {
        let count = current.substitutions.count
        if count == 0 { return "Nothing here reads differently from how it is written." }
        let base = count == 1 ? "1 span reads differently" : "\(count) spans read differently"
        return current.rejectedCount > 0
            ? "\(base) · \(current.rejectedCount) discarded"
            : base
    }

    // MARK: - Actions

    private func normaliseIfNeeded() async {
        guard settings.normaliseOnOpen, !current.isNormalised, availability.status.isAvailable else { return }
        await normalise()
    }

    private func normalise() async {
        let result = await normaliser.normalise(text: current.text)
        store.attach(substitutions: result.applied, rejected: result.rejected, to: current)
    }
}

/// One place to render a `GenerationFailure`, with retry offered only where it
/// could work.
struct FailureNote: View {
    let failure: GenerationFailure
    var retry: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(failure.message)
                .font(.caption)
                .foregroundStyle(Theme.textDim)
                .fixedSize(horizontal: false, vertical: true)

            if failure.isRetryable, let retry {
                Button("Try again", action: retry)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.accent)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}
