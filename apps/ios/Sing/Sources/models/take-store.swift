import Foundation

/// A recording of the user singing over one song's backing track.
struct Take: Codable, Identifiable, Hashable {
    let id: UUID
    let songID: String
    let songTitle: String
    let createdAt: Date
    let duration: Double
    let fileName: String

    var url: URL { TakeStore.recordingsDirectory.appendingPathComponent(fileName) }
    var song: Song? { SongLibrary.song(id: songID) }
}

/// Takes live in Documents: the audio as files, the metadata as one JSON index.
final class TakeStore: ObservableObject {
    static let shared = TakeStore()

    @Published private(set) var takes: [Take] = []

    static var recordingsDirectory: URL {
        let dir = documentsDirectory.appendingPathComponent("Recordings", isDirectory: true)
        if !FileManager.default.fileExists(atPath: dir.path) {
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        return dir
    }

    private static var documentsDirectory: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    private var indexURL: URL {
        Self.documentsDirectory.appendingPathComponent("takes.json")
    }

    init() {
        load()
    }

    /// Where a fresh recording should be written.
    func makeRecordingTarget() -> (url: URL, fileName: String) {
        let fileName = "\(UUID().uuidString).m4a"
        return (Self.recordingsDirectory.appendingPathComponent(fileName), fileName)
    }

    func add(_ take: Take) {
        takes.insert(take, at: 0)
        save()
    }

    func delete(_ take: Take) {
        try? FileManager.default.removeItem(at: take.url)
        takes.removeAll { $0.id == take.id }
        save()
    }

    func takes(forSong songID: String) -> [Take] {
        takes.filter { $0.songID == songID }
    }

    private func load() {
        guard let data = try? Data(contentsOf: indexURL) else { return }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let stored = (try? decoder.decode([Take].self, from: data)) ?? []
        // Drop entries whose audio has gone missing (e.g. deleted out from under us).
        takes = stored.filter { FileManager.default.fileExists(atPath: $0.url.path) }
    }

    private func save() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        guard let data = try? encoder.encode(takes) else { return }
        try? data.write(to: indexURL, options: .atomic)
    }
}
