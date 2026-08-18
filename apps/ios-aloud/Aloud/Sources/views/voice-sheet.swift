import AVFoundation
import SwiftUI

/// Voice picker. Changing voice re-renders the document, so the cost is stated
/// rather than discovered.
struct VoiceSheet: View {
    let controller: ReaderController

    @Environment(Settings.self) private var settings
    @Environment(\.dismiss) private var dismiss

    private var languageName: String {
        guard let code = controller.document.languageCode else { return "these" }
        return Locale.current.localizedString(forLanguageCode: code) ?? code
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(VoiceCatalog.groups(preferring: controller.document.languageCode)) { group in
                    Section(group.language) {
                        ForEach(group.voices, id: \.identifier) { voice in
                            Button {
                                controller.changeVoice(to: voice.identifier)
                                dismiss()
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(voice.name).foregroundStyle(Theme.text)
                                        if let quality = voice.quality.label {
                                            Text(quality)
                                                .font(.caption2)
                                                .foregroundStyle(Theme.accent)
                                        }
                                    }
                                    Spacer()
                                    if voice.identifier == settings.voiceIdentifier(forLanguage: controller.document.languageCode) {
                                        Image(systemName: "checkmark").foregroundStyle(Theme.accent)
                                    }
                                }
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
            .safeAreaInset(edge: .bottom) {
                Text("Chosen per language, so this only applies to \(languageName) documents. More voices install under Settings → Accessibility → Spoken Content → Voices — Enhanced and Premium downloads sound markedly better than the compact ones built in.")
                    .font(.caption)
                    .foregroundStyle(Theme.textFaint)
                    .multilineTextAlignment(.center)
                    .padding(20)
            }
        }
        .preferredColorScheme(.dark)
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
                    Text("Rendered synthesises the whole document up front and keeps a table of speech marks, so the scrubber and tap-to-seek work. Live starts speaking immediately and can do neither.")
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
