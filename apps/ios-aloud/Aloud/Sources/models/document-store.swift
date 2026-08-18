import Foundation
import Observation

/// The library, persisted as one JSON file per document under Application
/// Support. Rendered audio and its timeline live beside it in a cache directory
/// keyed by document id + voice, so they can be thrown away without losing the
/// user's text or their place in it.
@Observable
final class DocumentStore {
    private(set) var documents: [Document] = []

    private let directory: URL
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(directory: URL? = nil) {
        self.directory = directory ?? Self.defaultDirectory()
        try? FileManager.default.createDirectory(at: self.directory, withIntermediateDirectories: true)
        encoder.dateEncodingStrategy = .iso8601
        decoder.dateDecodingStrategy = .iso8601
        load()
        if documents.isEmpty { seedSamples() }
    }

    private static func defaultDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Library", isDirectory: true)
    }

    private func load() {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        documents = files
            .filter { $0.pathExtension == "json" }
            .compactMap { try? decoder.decode(Document.self, from: Data(contentsOf: $0)) }
            .sorted { $0.createdAt > $1.createdAt }
    }

    private func url(for id: UUID) -> URL {
        directory.appendingPathComponent("\(id.uuidString).json")
    }

    func add(_ document: Document) {
        documents.insert(document, at: 0)
        write(document)
    }

    func remove(_ document: Document) {
        documents.removeAll { $0.id == document.id }
        try? FileManager.default.removeItem(at: url(for: document.id))
        AudioCache.purge(documentID: document.id)
    }

    /// Called as playback advances, so closing the app mid-sentence resumes
    /// there. Writes are cheap (a few KB) but not free, so the reader only calls
    /// this on sentence boundaries and on disappear.
    func updatePosition(_ document: Document, characterOffset: Int) {
        guard let index = documents.firstIndex(where: { $0.id == document.id }) else { return }
        documents[index].characterOffset = characterOffset
        write(documents[index])
    }

    func rename(_ document: Document, to title: String) {
        guard let index = documents.firstIndex(where: { $0.id == document.id }) else { return }
        documents[index].title = title
        write(documents[index])
    }

    private func write(_ document: Document) {
        guard let data = try? encoder.encode(document) else { return }
        try? data.write(to: url(for: document.id), options: .atomic)
    }

    private func seedSamples() {
        for sample in SampleLibrary.documents { add(sample) }
    }
}
