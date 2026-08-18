import Foundation

/// A word-level speech mark: the mapping between a slice of the source text and
/// the moment it is spoken in the audio.
///
/// The shape is deliberately Speechify's `NestedChunk`: character indices into
/// the original string *and* millisecond offsets into the audio. Everything the
/// reader UI does — highlight, scrub, seek, resume — is a lookup in this table,
/// which is why it is a value type that survives being written to disk.
struct SpeechMark: Codable, Hashable {
    /// UTF-16 offset of the first character, into the document's full text.
    let start: Int
    /// UTF-16 offset one past the last character.
    let end: Int
    /// Milliseconds from the start of the audio.
    var startTime: Int
    /// Milliseconds from the start of the audio.
    var endTime: Int
    let value: String

    var range: NSRange { NSRange(location: start, length: end - start) }
}

/// A sentence-level mark holding the words inside it — Speechify's `SpeechMarks`
/// envelope. Sentences are the unit the transport controls move in (skip
/// forward/back) and the unit the reader scrolls to.
struct SpeechChunk: Codable, Hashable {
    let start: Int
    let end: Int
    var startTime: Int
    var endTime: Int
    let value: String
    var chunks: [SpeechMark]

    var range: NSRange { NSRange(location: start, length: end - start) }
}

/// The full timing table for one document in one voice.
///
/// Built once (by whichever `SpeechEngine` produced the audio) and then queried
/// on every frame of playback, so both directions are indexed: time → word for
/// highlighting, and character offset → time for tap-to-seek.
struct SpeechTimeline: Codable {
    var chunks: [SpeechChunk]
    /// Flattened words, ordered by `startTime`. The highlight loop hits this.
    var words: [SpeechMark]
    /// Total audio length in milliseconds.
    var durationMs: Int

    init(chunks: [SpeechChunk], durationMs: Int) {
        self.chunks = chunks
        self.words = chunks.flatMap(\.chunks)
        self.durationMs = durationMs
    }

    static let empty = SpeechTimeline(chunks: [], durationMs: 0)

    var isEmpty: Bool { words.isEmpty }
    var duration: TimeInterval { Double(durationMs) / 1000 }

    /// Index into `words` of the word being spoken at `time`.
    ///
    /// Speechify's own docs warn that marks have gaps — between the end of one
    /// word and the start of the next there is silence that belongs to neither.
    /// Comparing `startTime <= t < endTime` therefore blinks the highlight off
    /// between every word. Instead: take the last word that has *started*, which
    /// keeps the highlight parked on the word just spoken during the gap.
    func wordIndex(at time: TimeInterval) -> Int? {
        guard !words.isEmpty else { return nil }
        let ms = Int(time * 1000)
        guard ms >= words[0].startTime else { return nil }
        var low = 0, high = words.count - 1, found = 0
        while low <= high {
            let mid = (low + high) / 2
            if words[mid].startTime <= ms {
                found = mid
                low = mid + 1
            } else {
                high = mid - 1
            }
        }
        return found
    }

    /// Index into `chunks` of the sentence containing `wordIndex`.
    func chunkIndex(forWord wordIndex: Int) -> Int? {
        guard words.indices.contains(wordIndex) else { return nil }
        let offset = words[wordIndex].start
        return chunks.firstIndex { offset >= $0.start && offset < $0.end }
    }

    /// The first word at or after a character offset — tap-to-seek, and
    /// restoring a saved reading position.
    func wordIndex(atCharacterOffset offset: Int) -> Int? {
        words.firstIndex { $0.end > offset } ?? (words.isEmpty ? nil : words.count - 1)
    }

    func time(forWord index: Int) -> TimeInterval {
        guard words.indices.contains(index) else { return 0 }
        return Double(words[index].startTime) / 1000
    }
}
