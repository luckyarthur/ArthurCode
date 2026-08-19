import AVFoundation
import SwiftUI

/// Voice picker.
///
/// Two things are surfaced here that a cloud-voice app never has to think about,
/// and that a local-only one lives or dies by: **Personal Voice**, which is the
/// on-device answer to voice cloning, and **voice quality**, because iOS ships
/// compact voices that sound synthetic enough to put people off the whole app
/// while the good ones are a free download away.
struct VoiceSheet: View {
    let controller: ReaderController

    @Environment(Settings.self) private var settings
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    @State private var personalVoice = PersonalVoiceAccess()
    @State private var requesting = false

    private var language: String? { controller.document.languageCode }

    private var languageName: String {
        guard let language else { return "these" }
        return Locale.current.localizedString(forLanguageCode: language) ?? language
    }

    private var selected: String? {
        settings.voiceIdentifier(forLanguage: language)
    }

    var body: some View {
        NavigationStack {
            List {
                personalVoiceSection

                if VoiceCatalog.bestQuality(forLanguage: language)?.isCompact == true {
                    qualitySection
                }

                ForEach(VoiceCatalog.groups(preferring: language)) { group in
                    Section(group.language) {
                        ForEach(group.voices, id: \.identifier) { voice in
                            VoiceRow(voice: voice, isSelected: voice.identifier == selected) {
                                controller.changeVoice(to: voice.identifier)
                                dismiss()
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Voice")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }.tint(Theme.accent)
                }
            }
        }
        .preferredColorScheme(.dark)
        // Voices are banked and downloaded in Settings, so the catalogue can
        // change while this sheet is open in the background.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { personalVoice.refresh() }
        }
    }

    @ViewBuilder
    private var personalVoiceSection: some View {
        Section {
            if personalVoice.state == .authorized {
                ForEach(personalVoice.voices, id: \.identifier) { voice in
                    VoiceRow(voice: voice, isSelected: voice.identifier == selected) {
                        controller.changeVoice(to: voice.identifier)
                        dismiss()
                    }
                }
            } else if personalVoice.state.canRequest {
                Button {
                    requestPersonalVoice()
                } label: {
                    HStack {
                        Label("Use my Personal Voice", systemImage: "waveform.badge.mic")
                            .foregroundStyle(Theme.accent)
                        Spacer()
                        if requesting { ProgressView().tint(Theme.accent) }
                    }
                }
                .disabled(requesting)
            }
        } header: {
            Text("Your own voice")
        } footer: {
            Text(personalVoice.explanation)
        }
    }

    /// The honest pitch for downloading a better voice. It only appears when the
    /// language really has nothing but compact voices installed, so it is news
    /// rather than nagging.
    private var qualitySection: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Label("Only basic voices installed", systemImage: "speaker.wave.1")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Theme.accent)
                Text("The \(languageName) voices on this device are the compact ones iOS ships with. Enhanced and Premium voices are free downloads and sound dramatically better — get them in Settings → Accessibility → Spoken Content → Voices, then come back here.")
                    .font(.caption)
                    .foregroundStyle(Theme.textDim)
                Button("Open Settings") {
                    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
                    UIApplication.shared.open(url)
                }
                .font(.caption.weight(.medium))
                .tint(Theme.accent)
            }
            .padding(.vertical, 4)
        }
    }

    private func requestPersonalVoice() {
        requesting = true
        Task {
            await personalVoice.request()
            requesting = false
        }
    }
}

private struct VoiceRow: View {
    let voice: AVSpeechSynthesisVoice
    let isSelected: Bool
    let select: () -> Void

    var body: some View {
        Button(action: select) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(voice.name).foregroundStyle(Theme.text)
                    HStack(spacing: 6) {
                        if voice.isPersonalVoice {
                            Badge(text: "Personal")
                            Text("live only — no scrubbing")
                                .font(.caption2)
                                .foregroundStyle(Theme.textFaint)
                        } else if let quality = voice.quality.label {
                            Badge(text: quality)
                        }
                    }
                }
                Spacer()
                if isSelected {
                    Image(systemName: "checkmark").foregroundStyle(Theme.accent)
                }
            }
        }
    }
}

private struct Badge: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.caption2.weight(.semibold))
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Theme.accent.opacity(0.18), in: Capsule())
            .foregroundStyle(Theme.accent)
    }
}

/// Reading and engine settings — including the switch that swaps the whole
/// playback architecture underneath the same screen.
struct ReaderSettingsSheet: View {
    let controller: ReaderController

    @Environment(Settings.self) private var settings
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        @Bindable var settings = settings

        return NavigationStack {
            List {
                Section("Text") {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("Size").foregroundStyle(Theme.text)
                            Spacer()
                            Text("\(Int(settings.fontSize)) pt")
                                .font(.footnote.monospacedDigit())
                                .foregroundStyle(Theme.textDim)
                        }
                        Slider(value: $settings.fontSize, in: 14 ... 32, step: 1).tint(Theme.accent)
                    }
                    Toggle("Follow along while playing", isOn: $settings.autoScroll)
                        .tint(Theme.accent)
                }

                Section {
                    ForEach(EngineKind.allCases) { kind in
                        Button {
                            controller.changeEngine(to: kind)
                            dismiss()
                        } label: {
                            HStack(alignment: .top) {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(kind.label).foregroundStyle(Theme.text)
                                    Text(kind.detail)
                                        .font(.caption)
                                        .foregroundStyle(Theme.textDim)
                                }
                                Spacer()
                                if kind == settings.engineKind {
                                    Image(systemName: "checkmark").foregroundStyle(Theme.accent)
                                }
                            }
                        }
                    }
                } header: {
                    Text("Playback engine")
                } footer: {
                    // When the preference could not be granted, say so here
                    // rather than letting the missing scrubber read as a bug.
                    if let override = controller.engineOverride {
                        Text("\(override) Your preference is kept for other voices.")
                            .foregroundStyle(Theme.accent)
                    } else {
                        Text("Rendered synthesises the whole document up front and keeps a table of speech marks, so the scrubber and tap-to-seek work. Live starts speaking immediately and can do neither.")
                    }
                }

                Section("Storage") {
                    HStack {
                        Text("Rendered audio").foregroundStyle(Theme.text)
                        Spacer()
                        Text(formatted(AudioCache.totalBytes()))
                            .foregroundStyle(Theme.textDim)
                    }
                    Button("Clear rendered audio", role: .destructive) {
                        AudioCache.purgeAll()
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Reading")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }.tint(Theme.accent)
                }
            }
        }
        .preferredColorScheme(.dark)
    }

    private func formatted(_ bytes: Int64) -> String {
        ByteCountFormatter.string(fromByteCount: bytes, countStyle: .file)
    }
}
