import AVFoundation
import Foundation

/// Turns a document into an audio file plus the speech marks that index it.
///
/// This is the local stand-in for what a cloud TTS API returns from one call:
/// audio, and a table saying when each word happens inside it.
///
/// Two mechanisms produce the table, in order of preference:
///
/// 1. **`willSpeak marker:`** (iOS 17+) hands over an `AVSpeechSynthesisMarker`
///    carrying a text range *and* a `byteSampleOffset` into the audio being
///    written — precisely the pair a cloud API returns. Exact, so it wins.
/// 2. **`willSpeakRangeOfSpeechString`** + a running frame count, for iOS 16 and
///    for voices that announce ranges but emit no markers. Measured against (1)
///    it is accurate to roughly ±12 ms, which is why it served before.
///
/// The `toMarkerCallback:` overload of `write` looks like the intended route and
/// is not: it never fires for Apple's built-in voices (verified silent on both
/// iOS 18.2 and macOS 15). Markers reach us through the delegate instead.
///
/// Everything is rendered at `AVSpeechUtteranceDefaultSpeechRate`, i.e. the timeline
/// is always in 1× time. Speed is a playback concern (`AVAudioUnitTimePitch`),
/// so changing it never invalidates a mark.
@MainActor
final class SpeechRenderer: NSObject, AVSpeechSynthesizerDelegate {
    private let synthesizer = AVSpeechSynthesizer()

    private var audioFile: AVAudioFile?
    private var framesWritten: Int64 = 0
    private var sampleRate: Double = 0
    private var bytesPerFrame: Double = 0

    /// Marks from `willSpeak marker:` — the synthesiser's own byte offset into
    /// the audio it is producing. Exact, and the preferred source.
    /// Byte offsets restart at zero for every `write`, so each is banked against
    /// the frame count at the start of its chunk.
    private var byteMarks: [(location: Int, byteOffset: Int, chunkBaseFrames: Int64)] = []
    /// Marks from `willSpeakRangeOfSpeechString`, timed by counting frames
    /// handed over so far. Accurate to about ±12 ms — the fallback for iOS 16
    /// and for any voice that announces ranges but not markers.
    private var frameMarks: [(location: Int, time: Double)] = []

    private var utteranceBase = 0
    private var chunkBaseFrames: Int64 = 0
    private var continuation: CheckedContinuation<Void, Error>?
    private var cancelled = false

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func cancel() {
        cancelled = true
        synthesizer.stopSpeaking(at: .immediate)
        finish(throwing: CancellationError())
    }

    /// Render `document` in `voice` to `url`, reporting 0…1 progress.
    func render(
        document: Document,
        voice: AVSpeechSynthesisVoice,
        to url: URL,
        progress: @escaping (Double) -> Void
    ) async throws -> SpeechTimeline {
        // `write` does not fail loudly on a Personal Voice — it speaks the text
        // out of the earpiece and delivers no buffers, which would leave this
        // awaiting a continuation that never resumes. Refuse up front.
        guard voice.canPrerender else { throw SpeechError.cannotPrerender }

        cancelled = false
        framesWritten = 0
        sampleRate = 0
        bytesPerFrame = 0
        byteMarks = []
        frameMarks = []
        audioFile = nil
        try? FileManager.default.removeItem(at: url)

        let units = Self.renderUnits(for: document.text)
        guard !units.isEmpty else { throw SpeechError.renderFailed("the document has no readable text") }

        for (index, unit) in units.enumerated() {
            if cancelled { throw CancellationError() }
            try await speak(unit.text, base: unit.offset, voice: voice, to: url)
            progress(Double(index + 1) / Double(units.count))
        }

        audioFile = nil
        guard sampleRate > 0, framesWritten > 0 else {
            throw SpeechError.renderFailed("the synthesiser produced no audio")
        }
        let duration = Double(framesWritten) / sampleRate
        return Self.timeline(text: document.text, marks: resolvedMarks(), duration: duration)
    }

    private func speak(_ text: String, base: Int, voice: AVSpeechSynthesisVoice, to url: URL) async throws {
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        utteranceBase = base
        chunkBaseFrames = framesWritten

        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            continuation = cont
            synthesizer.write(utterance) { [weak self] buffer in
                // Delivered on the main queue, same as the delegate callbacks —
                // which is exactly what makes the frame count a valid clock.
                MainActor.assumeIsolated {
                    self?.append(buffer, to: url)
                }
            }
        }
    }

    private func append(_ buffer: AVAudioBuffer, to url: URL) {
        guard let pcm = buffer as? AVAudioPCMBuffer else { return }
        guard pcm.frameLength > 0 else {
            finish(throwing: nil)  // zero-length buffer is end-of-utterance
            return
        }
        do {
            if audioFile == nil {
                sampleRate = pcm.format.sampleRate
                bytesPerFrame = Double(pcm.format.streamDescription.pointee.mBytesPerFrame)
                audioFile = try AVAudioFile(forWriting: url, settings: Self.encodingSettings(for: pcm.format))
            }
            try audioFile?.write(from: pcm)
            framesWritten += Int64(pcm.frameLength)
        } catch {
            finish(throwing: SpeechError.renderFailed(error.localizedDescription))
        }
    }

    private func finish(throwing error: Error?) {
        guard let cont = continuation else { return }
        continuation = nil
        if let error { cont.resume(throwing: error) } else { cont.resume() }
    }

    /// The synthesiser telling us exactly where in its own audio a word begins.
    ///
    /// This is the real speech-mark source. Note it arrives through the
    /// *delegate* even while rendering — the `toMarkerCallback:` parameter of
    /// `write` never fires for Apple's built-in voices (verified empty on
    /// iOS 18.2 and macOS 15), so that overload is not the way in.
    @available(iOS 17.0, *)
    nonisolated func speechSynthesizer(
        _ synthesizer: AVSpeechSynthesizer,
        willSpeak marker: AVSpeechSynthesisMarker,
        utterance: AVSpeechUtterance
    ) {
        MainActor.assumeIsolated {
            guard marker.mark == .word else { return }  // no sentence marks are emitted
            byteMarks.append((
                location: utteranceBase + marker.textRange.location,
                byteOffset: marker.byteSampleOffset,
                chunkBaseFrames: chunkBaseFrames
            ))
        }
    }

    /// The pre-iOS-17 route: no audio offset is offered, so the count of frames
    /// handed over by the time the announcement arrives stands in for one.
    nonisolated func speechSynthesizer(
        _ synthesizer: AVSpeechSynthesizer,
        willSpeakRangeOfSpeechString characterRange: NSRange,
        utterance: AVSpeechUtterance
    ) {
        MainActor.assumeIsolated {
            guard sampleRate > 0 || framesWritten == 0 else { return }
            let time = sampleRate > 0 ? Double(framesWritten) / sampleRate : 0
            frameMarks.append((location: utteranceBase + characterRange.location, time: time))
        }
    }

    /// Prefer the byte-exact marks; fall back to frame counting if the
    /// synthesiser gave us none, or gave us something that cannot be true.
    private func resolvedMarks() -> [(location: Int, time: Double)] {
        guard sampleRate > 0, bytesPerFrame > 0, !byteMarks.isEmpty else { return frameMarks }

        let converted = byteMarks.map { mark in
            (
                location: mark.location,
                time: Double(mark.chunkBaseFrames) / sampleRate
                    + Double(mark.byteOffset) / bytesPerFrame / sampleRate
            )
        }
        let duration = Double(framesWritten) / sampleRate
        let sane = converted.allSatisfy { $0.time >= 0 && $0.time <= duration + 0.5 }
            && zip(converted, converted.dropFirst()).allSatisfy { $0.time <= $1.time + 0.001 }
        return sane ? converted : frameMarks
    }

    /// Write AAC, not the raw float PCM the synthesiser hands over.
    ///
    /// A cached render is per document *and* per voice, so the library is the
    /// thing that grows — and 22 kHz float PCM costs about 5 MB a minute against
    /// roughly 0.4 MB for AAC at this bit rate, with nothing audible lost on a
    /// speech signal. `AVAudioFile` encodes on write; the buffers still arrive
    /// as float and its `processingFormat` still matches them.
    static func encodingSettings(for format: AVAudioFormat) -> [String: Any] {
        [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: format.channelCount,
            AVEncoderBitRateKey: 48000,
        ]
    }

    // MARK: - Chunking

    struct RenderUnit {
        let text: String
        let offset: Int
    }

    /// Split into paragraph-sized utterances. One `write` per paragraph keeps
    /// prosody intact (the synthesiser still sees whole sentences) while giving
    /// the UI something to show progress against, and bounds how much has to be
    /// re-rendered if anything goes wrong. Over-long paragraphs are broken on
    /// sentence boundaries so a single wall of text can't monopolise a call.
    static func renderUnits(for text: String, maxLength: Int = 1200) -> [RenderUnit] {
        var units: [RenderUnit] = []
        let nsText = text as NSString

        for chunk in Tokenizer.chunks(of: text) {
            let sentence = nsText.substring(with: chunk.range)
            guard !sentence.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
            if let last = units.last,
               last.text.count + sentence.count <= maxLength,
               last.offset + (last.text as NSString).length == chunk.start,
               !last.text.contains("\n\n") {
                units[units.count - 1] = RenderUnit(text: last.text + sentence, offset: last.offset)
            } else {
                units.append(RenderUnit(text: sentence, offset: chunk.start))
            }
        }
        return units
    }

    // MARK: - Marks → timeline

    /// Join the announced marks onto the tokenizer's words.
    ///
    /// The two don't line up one-to-one: the synthesiser announces its own idea
    /// of a token (it keeps trailing punctuation, splits some compounds, skips
    /// others entirely). So each word takes the time of the last mark that began
    /// at or before it, which degrades gracefully into "hold the previous
    /// highlight" instead of losing sync.
    static func timeline(text: String, marks: [(location: Int, time: Double)], duration: Double) -> SpeechTimeline {
        let sorted = marks.sorted { $0.location < $1.location }
        var chunks = Tokenizer.chunks(of: text)
        var cursor = 0
        var lastTime = 0.0

        for c in chunks.indices {
            for w in chunks[c].chunks.indices {
                let word = chunks[c].chunks[w]
                while cursor < sorted.count, sorted[cursor].location <= word.start {
                    lastTime = max(lastTime, sorted[cursor].time)
                    cursor += 1
                }
                chunks[c].chunks[w].startTime = Int(lastTime * 1000)
            }
        }

        // End times are the next word's start — the gap between them is real
        // silence, and pretending otherwise makes the highlight flicker.
        var flat: [(c: Int, w: Int)] = []
        for c in chunks.indices { for w in chunks[c].chunks.indices { flat.append((c, w)) } }
        let durationMs = Int(duration * 1000)
        for i in flat.indices {
            let next = i + 1 < flat.count
                ? chunks[flat[i + 1].c].chunks[flat[i + 1].w].startTime
                : durationMs
            let here = chunks[flat[i].c].chunks[flat[i].w].startTime
            chunks[flat[i].c].chunks[flat[i].w].endTime = max(here, next)
        }
        for c in chunks.indices {
            chunks[c].startTime = chunks[c].chunks.first?.startTime ?? 0
            chunks[c].endTime = chunks[c].chunks.last?.endTime ?? durationMs
        }
        return SpeechTimeline(chunks: chunks, durationMs: durationMs)
    }
}
