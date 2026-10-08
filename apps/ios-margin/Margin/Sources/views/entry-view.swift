import SwiftUI

/// One entry, plus everything the model has to say about it.
///
/// The layout puts the user's own text first and at full size, and everything
/// generated below it in the accent colour. That is not decoration: in a
/// journal, the distinction between what you wrote and what a model wrote about
/// you is the most important thing on the screen.
struct EntryView: View {
    let entry: Entry

    @Environment(EntryStore.self) private var store
    @Environment(ModelAvailability.self) private var availability
    @Environment(Settings.self) private var settings

    @State private var analyst = EntryAnalyst()

    /// The live entry, re-read from the store so analysis attached after this
    /// view appeared shows up without passing a binding around.
    private var current: Entry {
        store.entries.first { $0.id == entry.id } ?? entry
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(current.createdAt, format: .dateTime.weekday(.wide).day().month(.wide).year())
                    .font(.caption)
                    .foregroundStyle(Theme.textFaint)

                Text(current.text)
                    .font(.body)
                    .foregroundStyle(Theme.text)
                    .textSelection(.enabled)

                Divider().overlay(Theme.separator)

                if availability.status.isAvailable {
                    analysisSection
                    ReflectionView(entry: current)
                } else {
                    UnavailableView(status: availability.status, compact: true)
                }
            }
            .padding(20)
        }
        .background(Theme.background)
        .navigationTitle(current.displayTitle)
        .navigationBarTitleDisplayMode(.inline)
        .task { await analyseIfNeeded() }
    }

    // MARK: - Analysis

    /// The payoff for ordering the schema deliberately: fields land in the order
    /// they are declared, so this fills top to bottom like someone reading and
    /// making notes, rather than appearing all at once after a pause.
    @ViewBuilder
    private var analysisSection: some View {
        if let analysis = current.analysis {
            AnalysisCard(
                themes: analysis.themes,
                people: analysis.people,
                places: analysis.places,
                mood: analysis.mood,
                intensity: analysis.intensity,
                openQuestion: analysis.openQuestion
            )
        } else if let draft = analyst.draft {
            AnalysisCard(
                themes: draft.themes ?? [],
                people: draft.people ?? [],
                places: draft.places ?? [],
                mood: draft.mood,
                intensity: draft.intensity,
                openQuestion: draft.openQuestion
            )
            .transition(.opacity)
        } else if analyst.isRunning {
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("Reading").font(.caption).foregroundStyle(Theme.textDim)
            }
        } else if let error = analyst.error {
            FailureNote(failure: error) {
                Task { await analyse() }
            }
        } else {
            Button("Analyse this entry") {
                Task { await analyse() }
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.accent)
        }
    }

    private func analyseIfNeeded() async {
        guard settings.analyseOnSave, current.analysis == nil, availability.status.isAvailable else { return }
        await analyse()
    }

    private func analyse() async {
        guard let analysis = await analyst.analyse(current) else { return }
        store.attach(analysis, to: current)
    }
}

/// Draws an analysis whether it is finished or half-written. Taking optionals
/// for the fields that stream lets one view serve both states — the alternative
/// is two nearly identical views that drift apart.
private struct AnalysisCard: View {
    let themes: [String]
    let people: [String]
    let places: [String]
    let mood: Mood?
    let intensity: Int?
    let openQuestion: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if !themes.isEmpty {
                ThemeChips(themes: themes)
            }

            if !people.isEmpty || !places.isEmpty {
                Text((people + places).joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(Theme.textDim)
            }

            if let mood {
                HStack(spacing: 6) {
                    Image(systemName: mood.symbol)
                    Text(mood.rawValue.capitalized)
                    if let intensity {
                        Text(String(repeating: "•", count: intensity))
                            .foregroundStyle(Theme.generated.opacity(0.6))
                    }
                }
                .font(.caption.weight(.medium))
                .foregroundStyle(Theme.generated)
            }

            if let openQuestion, !openQuestion.isEmpty {
                Text(openQuestion)
                    .font(.callout.italic())
                    .foregroundStyle(Theme.text)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .cardBackground()
        .animation(.easeOut(duration: 0.2), value: themes)
        .animation(.easeOut(duration: 0.2), value: mood)
    }
}

/// One place to render a `GenerationFailure`, so the retry button appears only
/// where retrying could actually work.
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
