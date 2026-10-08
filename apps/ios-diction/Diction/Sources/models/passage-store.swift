import Foundation
import Observation

/// Passages, one JSON file each under Application Support.
///
/// Nothing here imports `FoundationModels`. A passage with no substitutions is a
/// complete passage that the synthesiser reads perfectly well — slightly worse
/// on the hard bits, which is exactly how every TTS app worked before this.
@Observable
final class PassageStore {
    private(set) var passages: [Passage] = []

    private let directory: URL
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(directory: URL? = nil) {
        self.directory = directory ?? Self.defaultDirectory()
        try? FileManager.default.createDirectory(at: self.directory, withIntermediateDirectories: true)
        encoder.dateEncodingStrategy = .iso8601
        decoder.dateDecodingStrategy = .iso8601
        load()
        if passages.isEmpty { seedSamples() }
    }

    private static func defaultDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("Passages", isDirectory: true)
    }

    private func load() {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        passages = files
            .filter { $0.pathExtension == "json" }
            .compactMap { try? decoder.decode(Passage.self, from: Data(contentsOf: $0)) }
            .sorted { $0.createdAt > $1.createdAt }
    }

    private func url(for id: UUID) -> URL {
        directory.appendingPathComponent("\(id.uuidString).json")
    }

    func add(_ passage: Passage) {
        passages.insert(passage, at: 0)
        write(passage)
    }

    func remove(_ passage: Passage) {
        passages.removeAll { $0.id == passage.id }
        try? FileManager.default.removeItem(at: url(for: passage.id))
    }

    func updateText(_ passage: Passage, to text: String) {
        mutate(passage) {
            $0.text = text
            // Substitutions are positions in a string that no longer exists.
            // Some would still be findable, which is worse than none — a stale
            // half-map produces highlights that are subtly wrong rather than
            // obviously absent.
            $0.substitutions = []
            $0.rejectedCount = 0
            $0.normalisedAt = nil
        }
    }

    func attach(substitutions: [SpokenForm], rejected: Int, to passage: Passage) {
        mutate(passage) {
            $0.substitutions = substitutions
            $0.rejectedCount = rejected
            $0.normalisedAt = Date()
        }
    }

    func clearNormalisation(from passage: Passage) {
        mutate(passage) {
            $0.substitutions = []
            $0.rejectedCount = 0
            $0.normalisedAt = nil
        }
    }

    private func mutate(_ passage: Passage, _ change: (inout Passage) -> Void) {
        guard let index = passages.firstIndex(where: { $0.id == passage.id }) else { return }
        change(&passages[index])
        write(passages[index])
    }

    private func write(_ passage: Passage) {
        guard let data = try? encoder.encode(passage) else { return }
        try? data.write(to: url(for: passage.id), options: .atomic)
    }

    private func seedSamples() {
        for sample in SamplePassages.all { add(sample) }
    }
}
