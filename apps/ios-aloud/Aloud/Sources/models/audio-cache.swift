import Foundation

/// Where a rendered document lives on disk.
///
/// Audio and its timeline are one unit — a timeline is meaningless against
/// different audio — so they are written under a single key of document id +
/// voice, and deleted together. Both are derived data: losing the cache costs a
/// re-render, never a document or a reading position.
enum AudioCache {
    static var directory: URL = {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("Renders", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    private static func key(documentID: UUID, voiceID: String) -> String {
        let voice = voiceID.replacingOccurrences(of: ".", with: "-")
        return "\(documentID.uuidString)_\(voice)"
    }

    static func audioURL(documentID: UUID, voiceID: String) -> URL {
        directory.appendingPathComponent(key(documentID: documentID, voiceID: voiceID) + ".m4a")
    }

    static func timelineURL(documentID: UUID, voiceID: String) -> URL {
        directory.appendingPathComponent(key(documentID: documentID, voiceID: voiceID) + ".json")
    }

    static func cached(documentID: UUID, voiceID: String) -> (audio: URL, timeline: SpeechTimeline)? {
        let audio = audioURL(documentID: documentID, voiceID: voiceID)
        let marks = timelineURL(documentID: documentID, voiceID: voiceID)
        guard FileManager.default.fileExists(atPath: audio.path),
              let data = try? Data(contentsOf: marks),
              let timeline = try? JSONDecoder().decode(SpeechTimeline.self, from: data),
              !timeline.isEmpty
        else { return nil }
        return (audio, timeline)
    }

    static func store(_ timeline: SpeechTimeline, documentID: UUID, voiceID: String) {
        guard let data = try? JSONEncoder().encode(timeline) else { return }
        try? data.write(to: timelineURL(documentID: documentID, voiceID: voiceID), options: .atomic)
    }

    /// Drop every render of a document, whatever voice made it.
    static func purge(documentID: UUID) {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        for file in files where file.lastPathComponent.hasPrefix(documentID.uuidString) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    static func totalBytes() -> Int64 {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.fileSizeKey])) ?? []
        return files.reduce(0) { $0 + Int64((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
    }

    static func purgeAll() {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        for file in files { try? FileManager.default.removeItem(at: file) }
    }
}
