# Building it, step by step

Thirteen steps from an empty directory to a reader that highlights each word as it
speaks. Each one says what you are building, **which technology and why that one**, the
code, how to prove it works, and what it costs you to skip.

Steps 1–12 are built in `apps/ios-aloud` and the file paths point at working code.
Step 13 is the honest remaining gap.

**The through-line:** steps 1–6 get text and make noise. Step 7 makes the index that ties
them together. Steps 8–12 are all lookups in that index. If you only read one step, read 7.

---

## Step 1 — Project skeleton

**Goal.** An app that launches.

**Technology.** SwiftUI (iOS 17+) for the UI; **XcodeGen** so the project is a
`project.yml` in git rather than an unmergeable `.pbxproj`.

```yaml
# apps/ios-aloud/project.yml
targets:
  Aloud:
    type: application
    platform: iOS
    sources: [{ path: Aloud }]
    info:
      properties:
        UIBackgroundModes: [audio]          # required, and easy to forget until it fails
        NSCameraUsageDescription: …
        NSPhotoLibraryUsageDescription: …
```

**Verify.** `xcodegen generate && xcodebuild … build` succeeds; the app launches.

**Skip it and:** you add `UIBackgroundModes` at step 11 instead, after wondering for an
hour why audio dies when the screen locks.

> Regenerate the project after adding any file — XcodeGen snapshots the file list at
> generation time, so a new `.swift` file is invisible until you re-run it.

---

## Step 2 — Get text in

**Goal.** Four ways in: paste, web link, PDF, photograph.

**Technology, one per source.** `PDFKit` for PDFs (`page.string`); `Vision`'s
`VNRecognizeTextRequest` for photos, on-device and free; `URLSession` plus tag-stripping
for web pages; `PhotosUI` and `.fileImporter` for the pickers.

**The architectural rule that matters more than any of them:** import is the *only*
layer that knows about formats. Everything downstream sees one plain `String`. That is
why adding EPUB later is a day's work rather than a rewrite.

```swift
// apps/ios-aloud/Aloud/Sources/models/document.swift
struct Document: Identifiable, Codable, Hashable {
    var title: String
    var source: DocumentSource   // .pasted .web .pdf .scan
    var text: String             // ← everything downstream sees only this
    var characterOffset: Int
    var languageCode: String?
}
```

**Verify.** Import one of each; confirm the word counts are plausible.

**Skip it and:** format knowledge leaks into your player, and every new format touches
the whole app.

---

## Step 3 — Normalise the text

**Goal.** Turn extracted text into prose.

**Technology.** Plain string work — no framework. This step looks cosmetic and **is a
correctness requirement**.

PDF extraction hard-wraps at the column and hyphenates across lines. OCR emits one
observation per *printed* line. Feed either to a sentence tokenizer and it splits
mid-sentence — and every mark after that point is attached to the wrong text.

```swift
// apps/ios-aloud/Aloud/Sources/text/pdf-import.swift
text = text.replacingOccurrences(of: "-\n(\\p{Ll})", with: "$1", options: .regularExpression)
text = text.replacingOccurrences(of: "(\\S)\n(\\p{Ll})", with: "$1 $2", options: .regularExpression)
```

For HTML, convert block-level tags to paragraph breaks **before** stripping tags, or
sentences from different blocks fuse into one. And close up the space that stripping an
inline tag leaves behind, or you get `revision , reviewed on 10 August .` — which a
synthesiser reads with audible pauses.

**Verify.** Import a real article; read the first 200 characters. No `word-\nbreak`, no
space before punctuation, paragraphs intact.

**Skip it and:** your sentence boundaries are wrong, so your marks are wrong, and you
will debug it in the audio layer where the cause is invisible.

---

## Step 4 — Segment, and detect the language

**Goal.** Character ranges for every sentence and word — the skeleton the timings hang on.

**Technology.** `NLTokenizer` (ICU-backed, handles languages that do not use spaces).
`NLLanguageRecognizer` for the language, **from the text rather than the device locale**.

```swift
// apps/ios-aloud/Aloud/Sources/text/tokenizer.swift
let tokenizer = NLTokenizer(unit: .sentence)
tokenizer.string = text
tokenizer.enumerateTokens(in: text.startIndex ..< text.endIndex) { range, _ in
    // … convert to UTF-16 offsets, then tokenize words within
    return true
}
```

Do this **before** any audio exists. Both engines and any future cloud engine must agree
on what "word 41" refers to.

**Verify.** Token count is plausible; the ranges reconstruct the original text.

**Skip it and:** the device's language picks the voice, and an English article is read
by whichever voice the phone's locale implies. Aloud shipped this bug on its first run.

---

## Step 5 — Choose a voice

**Goal.** The best available voice for *this document*, remembered.

**Technology.** `AVSpeechSynthesisVoice`; quality ranking; Personal Voice authorisation.

Voice preference is stored **per language**, not globally — someone who reads English and
French wants one of each.

```swift
// apps/ios-aloud/Aloud/Sources/models/settings.swift
func voice(forLanguage language: String?) -> AVSpeechSynthesisVoice? {
    VoiceCatalog.voice(withIdentifier: voiceIdentifier(forLanguage: language))
}
```

Tell the user when only compact voices are installed (see §3 of the stack doc). It is the
single biggest quality win available to a local-only app and it is a free download.

**Verify.** Import a document in another language; confirm the voice follows the text.

**Skip it and:** users judge on the compact voice and conclude the app sounds bad.

---

## Step 6 — Speak it, the naive way

**Goal.** The twenty-line version that "works" — build it, then understand its limits.

**Technology.** `AVSpeechSynthesizer.speak` + `willSpeakRangeOfSpeechString`.

```swift
// apps/ios-aloud/Aloud/Sources/speech/live-engine.swift
func speechSynthesizer(_ s: AVSpeechSynthesizer,
                       willSpeakRangeOfSpeechString characterRange: NSRange,
                       utterance: AVSpeechUtterance) {
    let location = base + characterRange.location
    onWordIndex?(index(forCharacterOffset: location))
}
```

This highlights words correctly and starts instantly. It also **cannot**: show a
duration, seek, scrub, resume at a timestamp, or change speed without restarting the
sentence — because there is no audio *object*, only a performance in progress.

Keep it. It is not a throwaway: it is the only way to play a Personal Voice (§4 of the
stack doc), and the route to instant start.

**Verify.** Words highlight in time with the speech.

**Skip it and:** you have no fallback for voices that refuse to render, and no
instant-start path.

---

## Step 7 — Speech marks ⭐

**Goal.** A table mapping every word to its position in the text *and* in the audio.
This is the app.

**Technology.** `AVSpeechSynthesizer.write` for the audio, plus `willSpeak(marker:)`
(iOS 17+) for `AVSpeechSynthesisMarker.byteSampleOffset`.

```swift
// apps/ios-aloud/Aloud/Sources/models/speech-marks.swift
struct SpeechMark: Codable, Hashable {
    let start: Int       // UTF-16 offset into the text
    let end: Int
    var startTime: Int   // milliseconds into the audio
    var endTime: Int
    let value: String
}
```

Two indices per word. Highlight is a lookup one way; tap-to-seek is a lookup the other.

Render **per paragraph**, not per document: prosody survives (the synthesiser still sees
whole sentences), you get progress to show, and failures are bounded.

```swift
// apps/ios-aloud/Aloud/Sources/speech/speech-renderer.swift
guard voice.canPrerender else { throw SpeechError.cannotPrerender }   // Personal Voice

for (index, unit) in units.enumerated() {
    try await speak(unit.text, base: unit.offset, voice: voice, to: url)
    progress(Double(index + 1) / Double(units.count))
}
```

Three findings that are not in the headers, each verified by probe:

1. **`write(_:toBufferCallback:toMarkerCallback:)` never fires its marker callback** for
   Apple's built-in voices. Markers come through the *delegate* instead — during `write`.
2. **Byte offsets restart at zero per `write` call.** Bank each against the frame count
   at the start of its chunk.
3. **Only `.word` marks are emitted**, never `.sentence`. Sentences come from Step 4.

Keep the frame-counting path as a fallback for iOS 16 and voices that emit no markers;
choose between them once, at the end:

```swift
let sane = converted.allSatisfy { $0.time >= 0 && $0.time <= duration + 0.5 }
    && zip(converted, converted.dropFirst()).allSatisfy { $0.time <= $1.time + 0.001 }
return sane ? converted : frameMarks
```

**Verify.** Print every mark with its derived timestamp. Monotonic, inside the duration,
last word slightly before the end (trailing silence is expected).

**Skip it and:** you have Step 6 forever. No scrubber, no seeking, no real progress bar.

---

## Step 8 — Store audio and marks together

**Goal.** Don't re-render every time the document is opened.

**Technology.** `AVAudioFile` with AAC settings; a cache keyed by document **and** voice.

They are **one unit** — a timeline against different audio is worse than none — so they
are written and deleted together. Both are *derived* data: losing the cache costs a
re-render, never a document or a reading position.

```swift
// apps/ios-aloud/Aloud/Sources/models/audio-cache.swift
private static func key(documentID: UUID, voiceID: String) -> String {
    let voice = voiceID.replacingOccurrences(of: ".", with: "-")
    return "\(documentID.uuidString)_\(voice)"
}
```

**Verify.** Reopen a document — it plays immediately. Check the cache size is AAC-scale
(~0.4 MB/minute), not PCM-scale (~5 MB/minute).

**Skip it and:** every open costs a full render, and a library of renders fills the disk.

---

## Step 9 — Play, seek, and stretch time

**Goal.** Scrubbing, and 4.5× that still sounds like a person.

**Technology.** `AVAudioEngine` → `AVAudioPlayerNode` → `AVAudioUnitTimePitch` → mixer.
**Not `AVAudioPlayer`**, whose `rate` caps at 2×.

Position comes from the *player node*, which counts source-file frames — so it stays in
1× time regardless of the stretch rate, matching the clock the marks were written
against. That single property is why speed costs nothing.

**Verify.** Set 4.5× and confirm the highlight still lands on the correct final word.
(Measured: 27 s of audio played in ~6 s of wall time, highlight correct throughout.)

**Skip it and:** you cap at 2×, in a category of app that is judged at 4×.

---

## Step 10 — Highlight and tap-to-seek

**Goal.** The word lights up; tapping any word jumps there.

**Technology.** **TextKit via `UITextView`**, wrapped in `UIViewRepresentable`. SwiftUI
`Text` cannot hit-test to a character index, so tap-to-seek is impossible with it; and
rebuilding an `AttributedString` per word is hopeless at 4×.

Edit the two changed ranges in place — O(one sentence), whatever the document's length:

```swift
// apps/ios-aloud/Aloud/Sources/views/reader-text-view.swift
storage.beginEditing()
storage.removeAttribute(.backgroundColor, range: previousRange)
storage.addAttribute(.backgroundColor, value: UIColor(Theme.wordHighlight), range: newRange)
storage.endEditing()
```

Hit-testing:

```swift
guard let position = textView.closestPosition(to: point) else { return }
let offset = textView.offset(from: textView.beginningOfDocument, to: position)
onTapCharacter(offset)
```

**Follow the sentence, not the word** — scrolling on every word makes the page twitch.

**Verify.** Tap a word mid-document; playback jumps there and the page scrolls so the
sentence sits about a third down.

**Skip it and:** you rebuild attributed strings per word and drop frames at speed.

---

## Step 11 — Background audio and the lock screen

**Goal.** Keeps playing with the screen off; controllable from the lock screen.

**Technology.** `AVAudioSession` `.playback`/`.spokenAudio`, `MPNowPlayingInfoCenter`,
`MPRemoteCommandCenter`, plus interruption handling.

**Skip by sentence, not ±15 s.** Text has structure audio doesn't, and "again, from the
top of that sentence" is what a listener who missed something actually wants.

Enable `changePlaybackPositionCommand` only when the active engine can seek.

**Verify.** Lock the screen — audio continues, the card shows title and progress, the
buttons work.

**Skip it and:** the app stops the moment the screen locks, which for a listening app is
the whole use case.

---

## Step 12 — Persist the reading position

**Goal.** Reopen tomorrow, resume mid-sentence.

**Technology.** A **character offset**. Not a word index, not a timestamp.

Word indices and timestamps both belong to one render in one voice. Change voice and the
timeline is thrown away — but a character offset is a property of the *text*, so it
survives.

```swift
// apps/ios-aloud/Aloud/Sources/speech/reader-controller.swift
if let resume = engine.timeline.wordIndex(atCharacterOffset: document.characterOffset), resume > 0 {
    engine.seek(toWord: resume)
}
```

Save on **sentence boundaries**, not every word — a disk write per word is silly.

**Verify.** Play halfway, force-quit, reopen: it resumes there. Then change voice and
confirm the position survives the re-render.

**Skip it and:** changing voice loses the user's place, every time.

---

## Step 13 — Polish to v1 *(not built)*

The honest remaining gap for a shippable reading app.

| Task | Technology | Why it matters |
|---|---|---|
| **Streaming while rendering** | play paragraph 1 on `LiveEngine` while `PrerenderedEngine` renders the rest | A 10,000-word import currently renders ~60 min of audio behind a progress bar. **The sharpest gap.** The seam exists — both engines already implement one `SpeechEngine` protocol. |
| **EPUB import** | unzip + parse OPF/XHTML spine | One file under `text/`, returning plain text plus a `DocumentSource` case. Nothing downstream changes. |
| **Share Extension** | `NSExtensionPointIdentifier: share-services` | Share from Safari — Safari does the fetching, so paywalled and logged-in pages work, and the app makes no network call at all. |
| **Dynamic Type & VoiceOver** | `UIFontMetrics`, accessibility traits | Speechify's Apple Design Award was for *Inclusivity*. A reading app that fights the system text stack forfeits this. |
| **App Store prep** | privacy labels, TestFlight | Privacy labels are short here: nothing is collected. |

---

## Verifying the whole thing

Rendered engine: play, confirm the highlight tracks; tap a word mid-document and confirm
it seeks; drag the scrubber and confirm the highlight lands where you dropped it; set
4.5× and confirm the final word is still correct.

Then switch to the live engine and try the same four things. Two work, two are gone —
and that difference is the entire argument for Step 7.

```bash
cd apps/ios-aloud && xcodegen generate && xcodebuild -project Aloud.xcodeproj -scheme Aloud -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 16 Plus' -derivedDataPath build build
```
