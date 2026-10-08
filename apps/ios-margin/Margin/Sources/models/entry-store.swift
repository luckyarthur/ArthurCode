import Foundation
import Observation

/// The journal, persisted as one JSON file per entry under Application Support.
///
/// Nothing here knows the model exists. That is deliberate: the store is the
/// user's record, and it has to be complete and editable on a device where
/// Apple Intelligence will never turn on. `analysis` and `reflection` are
/// fields the intelligence layer happens to fill in later, the way a sync
/// engine might.
@Observable
final class EntryStore {
    private(set) var entries: [Entry] = []

    private let directory: URL
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(directory: URL? = nil) {
        self.directory = directory ?? Self.defaultDirectory()
        try? FileManager.default.createDirectory(at: self.directory, withIntermediateDirectories: true)
        encoder.dateEncodingStrategy = .iso8601
        decoder.dateDecodingStrategy = .iso8601
        load()
        if entries.isEmpty { seedSamples() }
    }

    private static func defaultDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Entries", isDirectory: true)
    }

    private func load() {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        entries = files
            .filter { $0.pathExtension == "json" }
            .compactMap { try? decoder.decode(Entry.self, from: Data(contentsOf: $0)) }
            .sorted { $0.createdAt > $1.createdAt }
    }

    private func url(for id: UUID) -> URL {
        directory.appendingPathComponent("\(id.uuidString).json")
    }

    func add(_ entry: Entry) {
        entries.insert(entry, at: 0)
        entries.sort { $0.createdAt > $1.createdAt }
        write(entry)
    }

    func remove(_ entry: Entry) {
        entries.removeAll { $0.id == entry.id }
        try? FileManager.default.removeItem(at: url(for: entry.id))
        if let conversationID = entry.conversationID {
            TranscriptStore.shared.delete(conversationID)
        }
    }

    func updateText(_ entry: Entry, to text: String) {
        mutate(entry) {
            $0.text = text
            // The analysis described the old text. Keeping it would leave the
            // library showing a title for an entry that no longer says that.
            $0.analysis = nil
            $0.reflection = nil
        }
    }

    func attach(_ analysis: EntryAnalysis, to entry: Entry) {
        mutate(entry) { $0.analysis = analysis }
    }

    func attach(reflection: String, to entry: Entry) {
        mutate(entry) { $0.reflection = reflection }
    }

    func attach(conversationID: UUID, to entry: Entry) {
        mutate(entry) { $0.conversationID = conversationID }
    }

    func clearGenerated(from entry: Entry) {
        mutate(entry) {
            $0.analysis = nil
            $0.reflection = nil
        }
    }

    /// Every entry except this one, newest first. This is what the search tool
    /// reads: an entry's own text is already in the prompt, so including it
    /// again would let the model "find" the thing it was just handed and cite
    /// it as corroboration from the past.
    func others(than entry: Entry) -> [Entry] {
        entries.filter { $0.id != entry.id }
    }

    private func mutate(_ entry: Entry, _ change: (inout Entry) -> Void) {
        guard let index = entries.firstIndex(where: { $0.id == entry.id }) else { return }
        change(&entries[index])
        write(entries[index])
    }

    private func write(_ entry: Entry) {
        guard let data = try? encoder.encode(entry) else { return }
        try? data.write(to: url(for: entry.id), options: .atomic)
    }

    /// A first launch with an empty journal cannot demonstrate the search tool —
    /// there is nothing to search. These give the model a past to find.
    private func seedSamples() {
        for sample in SampleEntries.all { add(sample) }
    }
}
