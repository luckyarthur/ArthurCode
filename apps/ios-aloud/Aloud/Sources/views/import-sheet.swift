import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// The four import paths, behind one sheet.
///
/// Each one ends in the same place — a `Document` holding plain text — which is
/// the reason the rest of the app has no idea where anything came from.
struct ImportSheet: View {
    @Environment(DocumentStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var mode: Mode = .paste
    @State private var pasted = ""
    @State private var title = ""
    @State private var link = ""
    @State private var photo: PhotosPickerItem?
    @State private var pickingFile = false
    @State private var busy: String?
    @State private var error: String?

    enum Mode: String, CaseIterable, Identifiable {
        case paste, link, file, scan
        var id: String { rawValue }

        var label: String {
            switch self {
            case .paste: "Text"
            case .link: "Link"
            case .file: "PDF"
            case .scan: "Scan"
            }
        }

        var symbol: String {
            switch self {
            case .paste: "doc.on.clipboard"
            case .link: "globe"
            case .file: "doc.richtext"
            case .scan: "text.viewfinder"
            }
        }
    }

    var body: some View {
        NavigationStack {
            ZStack {
                Theme.background.ignoresSafeArea()

                VStack(spacing: 18) {
                    Picker("Source", selection: $mode) {
                        ForEach(Mode.allCases) { mode in
                            Label(mode.label, systemImage: mode.symbol).tag(mode)
                        }
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal, 16)

                    switch mode {
                    case .paste: pasteForm
                    case .link: linkForm
                    case .file: fileForm
                    case .scan: scanForm
                    }

                    Spacer(minLength: 0)
                }
                .padding(.top, 12)

                if let busy {
                    BusyOverlay(message: busy)
                }
            }
            .navigationTitle("Add to library")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Cancel") { dismiss() }.tint(Theme.textDim)
                }
            }
            .alert("Import failed", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK", role: .cancel) { error = nil }
            } message: {
                Text(error ?? "")
            }
            .fileImporter(isPresented: $pickingFile, allowedContentTypes: [.pdf, .plainText]) { result in
                handleFile(result)
            }
            .onChange(of: photo) { _, item in
                guard let item else { return }
                handlePhoto(item)
            }
        }
        .preferredColorScheme(.dark)
    }

    // MARK: - Forms

    private var pasteForm: some View {
        VStack(spacing: 12) {
            TextField("Title (optional)", text: $title)
                .textFieldStyle(.plain)
                .padding(14)
                .cardBackground()

            TextEditor(text: $pasted)
                .scrollContentBackground(.hidden)
                .padding(10)
                .frame(minHeight: 220)
                .cardBackground()
                .overlay(alignment: .topLeading) {
                    if pasted.isEmpty {
                        Text("Paste or type anything you would rather listen to.")
                            .foregroundStyle(Theme.textFaint)
                            .padding(18)
                            .allowsHitTesting(false)
                    }
                }

            Button("Add") { addPasted() }
                .buttonStyle(.borderedProminent)
                .tint(Theme.accent)
                .disabled(pasted.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .padding(.horizontal, 16)
        .foregroundStyle(Theme.text)
    }

    private var linkForm: some View {
        VStack(spacing: 12) {
            TextField("https://example.com/article", text: $link)
                .textFieldStyle(.plain)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.URL)
                .padding(14)
                .cardBackground()

            Button("Fetch and add") { fetchLink() }
                .buttonStyle(.borderedProminent)
                .tint(Theme.accent)
                .disabled(URL(string: link.trimmingCharacters(in: .whitespaces))?.host() == nil)

            Text("The page is stripped down to its prose — scripts, navigation and boilerplate are dropped before anything is spoken.")
                .font(.caption)
                .foregroundStyle(Theme.textFaint)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 16)
        .foregroundStyle(Theme.text)
    }

    private var fileForm: some View {
        VStack(spacing: 12) {
            Button {
                pickingFile = true
            } label: {
                Label("Choose a PDF or text file", systemImage: "folder")
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.accent)

            Text("Text is lifted from the PDF's text layer. A scanned PDF has no text layer — photograph the page under Scan instead.")
                .font(.caption)
                .foregroundStyle(Theme.textFaint)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 16)
    }

    private var scanForm: some View {
        VStack(spacing: 12) {
            PhotosPicker(selection: $photo, matching: .images) {
                Label("Choose a photo of a page", systemImage: "photo.on.rectangle")
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            }
            .buttonStyle(.borderedProminent)
            .tint(Theme.accent)

            Text("Vision reads the text off the image, sorts it back into reading order, and rejoins lines that were only wrapped.")
                .font(.caption)
                .foregroundStyle(Theme.textFaint)
                .multilineTextAlignment(.center)
        }
        .padding(.horizontal, 16)
    }

    // MARK: - Actions

    private func addPasted() {
        let text = ArticleExtractor.normalise(pasted)
        let name = title.trimmingCharacters(in: .whitespacesAndNewlines)
        store.add(
            Document(
                title: name.isEmpty ? firstLineTitle(of: text) : name,
                source: .pasted,
                text: text
            )
        )
        dismiss()
    }

    private func fetchLink() {
        guard let url = URL(string: link.trimmingCharacters(in: .whitespaces)) else { return }
        busy = "Fetching the page…"
        Task {
            do {
                let article = try await ArticleExtractor.fetch(url)
                store.add(
                    Document(
                        title: article.title,
                        source: .web,
                        origin: url.absoluteString,
                        text: article.text
                    )
                )
                busy = nil
                dismiss()
            } catch {
                busy = nil
                self.error = error.localizedDescription
            }
        }
    }

    private func handleFile(_ result: Result<URL, Error>) {
        switch result {
        case .failure(let failure):
            error = failure.localizedDescription
        case .success(let url):
            busy = "Reading the file…"
            Task {
                do {
                    if url.pathExtension.lowercased() == "pdf" {
                        let parsed = try PDFImporter.text(from: url)
                        store.add(
                            Document(
                                title: parsed.title,
                                source: .pdf,
                                origin: "\(parsed.pages) pages",
                                text: parsed.text
                            )
                        )
                    } else {
                        let scoped = url.startAccessingSecurityScopedResource()
                        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                        let text = try String(contentsOf: url, encoding: .utf8)
                        store.add(
                            Document(
                                title: url.deletingPathExtension().lastPathComponent,
                                source: .pasted,
                                text: ArticleExtractor.normalise(text)
                            )
                        )
                    }
                    busy = nil
                    dismiss()
                } catch {
                    busy = nil
                    self.error = error.localizedDescription
                }
            }
        }
    }

    private func handlePhoto(_ item: PhotosPickerItem) {
        busy = "Recognising text…"
        Task {
            do {
                guard let data = try await item.loadTransferable(type: Data.self),
                      let image = UIImage(data: data) else {
                    throw ImportError.unreadable
                }
                let text = try await OCRImporter.text(from: image)
                store.add(Document(title: firstLineTitle(of: text), source: .scan, text: text))
                busy = nil
                dismiss()
            } catch {
                busy = nil
                photo = nil
                self.error = error.localizedDescription
            }
        }
    }

    private func firstLineTitle(of text: String) -> String {
        let first = text
            .components(separatedBy: .newlines)
            .first(where: { !$0.trimmingCharacters(in: .whitespaces).isEmpty }) ?? "Untitled"
        return String(first.prefix(60)).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

private struct BusyOverlay: View {
    let message: String

    var body: some View {
        ZStack {
            Theme.background.opacity(0.8).ignoresSafeArea()
            VStack(spacing: 12) {
                ProgressView().tint(Theme.accent)
                Text(message)
                    .font(.subheadline)
                    .foregroundStyle(Theme.textDim)
            }
            .padding(28)
            .cardBackground()
        }
    }
}
