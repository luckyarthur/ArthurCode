import Foundation

/// One sung word, with the timing it was rendered at in the backing track.
struct LyricWord: Codable, Hashable {
    let text: String
    let start: Double
    let end: Double
}

struct LyricLine: Codable, Hashable, Identifiable {
    let text: String
    let start: Double
    let end: Double
    let words: [LyricWord]

    var id: Double { start }
}

struct Song: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    let artist: String
    let mood: String
    let bpm: Int
    let duration: Double
    let audio: String
    let lines: [LyricLine]

    var audioURL: URL? {
        let name = (audio as NSString).deletingPathExtension
        let ext = (audio as NSString).pathExtension
        return Bundle.main.url(forResource: name, withExtension: ext)
    }

    /// The line to keep centred on screen: the one being sung, or — in the gaps
    /// between lines — the one coming up.
    func focusIndex(at time: Double) -> Int {
        var index = 0
        for (i, line) in lines.enumerated() where time >= line.start - 1.6 {
            index = i
        }
        return index
    }

    /// The line actually being sung right now, if any.
    func activeIndex(at time: Double) -> Int? {
        lines.firstIndex { time >= $0.start - 0.2 && time <= $0.end + 0.3 }
    }
}

enum SongLibrary {
    static let all: [Song] = load()

    static func song(id: String) -> Song? {
        all.first { $0.id == id }
    }

    private struct Manifest: Codable {
        let songs: [Song]
    }

    private static func load() -> [Song] {
        guard let url = Bundle.main.url(forResource: "songs", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let manifest = try? JSONDecoder().decode(Manifest.self, from: data)
        else {
            assertionFailure("songs.json is missing or malformed")
            return []
        }
        return manifest.songs
    }
}
