# The iOS speech stack

Every API you need to build a Speechify-class reader, what each one is actually for,
and the gotcha in each that costs a day if you meet it late.

Code here is either lifted from `apps/ios-aloud` (which builds and runs) or from probes
that were executed on an iPhone 16 Plus simulator running iOS 18.2. Measurements are
from those runs, not from documentation.

---

## 1. `AVSpeechSynthesizer` — two completely different modes

One class, two modes, and **the choice between them is the app's architecture**, not a
detail.

```swift
let synthesizer = AVSpeechSynthesizer()
let utterance = AVSpeechUtterance(string: "Hello there.")
utterance.voice = AVSpeechSynthesisVoice(language: "en-US")

// Mode 1 — speak. Audio goes to the output. Nothing is returned.
synthesizer.speak(utterance)

// Mode 2 — write. PCM buffers are handed to you. Nothing is heard.
synthesizer.write(utterance) { buffer in
    guard let pcm = buffer as? AVAudioPCMBuffer else { return }
    if pcm.frameLength == 0 { /* end of utterance */ return }
    // append to an AVAudioFile…
}
```

| | `speak` | `write` |
|---|---|---|
| Starts | instantly | after a render |
| Produces | sound | an audio object you own |
| Can seek | no | yes |
| Duration known | no | yes |
| Speed change | restart the utterance | a playback setting |

A serious reader needs **both**: `write` for the main experience, `speak` for instant
start and for voices that refuse to be written (§4).

> **Gotcha.** `write`'s buffer callback delivers a **zero-length buffer** to signal
> end-of-utterance. If you only watch for buffers you will wait forever.

> **Gotcha.** `write` drives its callbacks through the main run loop. Blocking the main
> thread waiting for it deadlocks — the first version of my probe did exactly this and
> printed nothing at all. Use a continuation and let the run loop turn.

---

## 2. `AVSpeechUtterance` — the request

```swift
let utterance = AVSpeechUtterance(string: text)
utterance.voice = voice
utterance.rate = AVSpeechUtteranceDefaultSpeechRate  // 0.5 == "normal"
utterance.pitchMultiplier = 1.0
utterance.preUtteranceDelay = 0
```

`rate` runs `AVSpeechUtteranceMinimumSpeechRate ... AVSpeechUtteranceMaximumSpeechRate`
(0…1), with `AVSpeechUtteranceDefaultSpeechRate` = 0.5 as normal. **The scale is not
documented in multiples**, so there is no honest mapping from "2×" to a rate value —
only an approximation:

```swift
// apps/ios-aloud/Aloud/Sources/speech/speech-engine.swift
static func utteranceRate(for multiplier: Float) -> Float {
    let normal = AVSpeechUtteranceDefaultSpeechRate
    if multiplier <= 1 { return max(AVSpeechUtteranceMinimumSpeechRate, normal * multiplier) }
    let span = (multiplier - 1) / (4.5 - 1)
    return min(AVSpeechUtteranceMaximumSpeechRate, normal + span * (1 - normal))
}
```

This approximation is a good reason to prefer the rendered path, which gets exact
ratios from a time-pitch unit instead (§7).

**SSML** (iOS 16+):

```swift
let utterance = AVSpeechUtterance(ssmlRepresentation: "<speak>Hello <break time=\"500ms\"/> there.</speak>")
```

> **Gotcha.** Returns `nil` on invalid SSML — it is a failable initialiser.
> `pitchMultiplier` and friends are **ignored** for SSML utterances.
> Worst of all, marker `textRange`s then index the **SSML string**, not your plain text,
> so every offset in your app is silently wrong unless you map back. Aloud does not use
> SSML for exactly this reason.

---

## 3. `AVSpeechSynthesisVoice` — and why on-device voices get a bad name

```swift
AVSpeechSynthesisVoice.speechVoices()          // everything installed
AVSpeechSynthesisVoice(language: "en-US")      // default for a language
AVSpeechSynthesisVoice(identifier: storedID)   // restore a saved choice
```

Three quality tiers, and the difference is enormous:

| `voice.quality` | What it is |
|---|---|
| `.default` | The compact voice iOS ships with. Noticeably synthetic. |
| `.enhanced` | A free download. Dramatically better. |
| `.premium` | A free download. Better still. |

Most people never learn the good voices exist, judge the app by the compact one, and
leave. **Surface this.** Aloud checks the best tier installed for the document's
language and says so when it is only compact:

```swift
// apps/ios-aloud/Aloud/Sources/speech/voice-catalog.swift
static func bestQuality(forLanguage language: String?) -> AVSpeechSynthesisVoiceQuality? {
    let target = language ?? preferredLanguage()
    return matches(for: target, in: selectableVoices()).map(\.quality).max(by: { $0.rank < $1.rank })
}
```

Users install more at **Settings → Accessibility → Spoken Content → Voices**. There is
no public API to trigger that download.

`voiceTraits` is an `OptionSet` — filter novelty voices by trait, never by guessing from
the name:

```swift
AVSpeechSynthesisVoice.speechVoices().filter {
    !$0.voiceTraits.contains(.isNoveltyVoice) && !$0.voiceTraits.contains(.isPersonalVoice)
}
```

> **Gotcha.** `AVSpeechSynthesisVoice.currentLanguageCode()` reflects the *device*, not
> the text. An English article on a device set to Chinese gets read by a Chinese voice —
> which is exactly what Aloud did on its first run. Detect the document's language
> instead (§10).

---

## 4. Personal Voice — on-device voice cloning

The local answer to the one Speechify feature that genuinely needs a server elsewhere.
The user banks a voice from their own recordings in **Settings → Accessibility →
Personal Voice**; your app asks permission to use it. No plist key is required.

```swift
// apps/ios-aloud/Aloud/Sources/speech/personal-voice.swift
let status = await withCheckedContinuation { continuation in
    AVSpeechSynthesizer.requestPersonalVoiceAuthorization { continuation.resume(returning: $0) }
}
// .notDetermined | .denied | .unsupported | .authorized
if status == .authorized {
    let personal = AVSpeechSynthesisVoice.speechVoices().filter {
        $0.voiceTraits.contains(.isPersonalVoice)
    }
}
```

> **The gotcha that shapes your architecture.** A Personal Voice **cannot be written to
> a file.** `write` refuses it — *"Cannot use AVSpeechSynthesizerBufferCallback with
> Personal Voices, defaulting to output channel"* — and **speaks the text aloud instead
> of returning buffers**. If you await buffers you will hang while the phone talks. It
> is deliberate: a file would be a copy of someone's cloned voice.

So "can this be pre-rendered" is a property of the **voice**, and belongs in the type
system rather than in a special case inside a renderer:

```swift
// apps/ios-aloud/Aloud/Sources/speech/personal-voice.swift
extension AVSpeechSynthesisVoice {
    var isPersonalVoice: Bool { voiceTraits.contains(.isPersonalVoice) }
    var canPrerender: Bool { !isPersonalVoice }
}
```

> **Also:** `.unsupported` on the Simulator and on older hardware, so the authorised path
> cannot be tested there at all.

---

## 5. Speech marks — the centre of the entire subject

Playing audio is easy. Knowing **which word is being spoken at 14.0 seconds** is the
problem, and everything else — highlight, scrubber, tap-to-seek, resume — is a lookup in
the answer.

`AVSpeechSynthesisMarker` (iOS 16+) *is* that answer, and its shape is precisely the
schema Speechify's API returns:

```swift
marker.mark              // .word | .sentence | .paragraph | .phoneme | .bookmark
marker.textRange         // NSRange into the text
marker.byteSampleOffset  // byte offset into the audio
```

Two indices per unit — one into text, one into audio.

### How to actually get them (this is not what the headers imply)

The SDK offers what looks like the obvious route:

```swift
synthesizer.write(utterance, toBufferCallback: { … }, toMarkerCallback: { markers in … })
```

**It never fires for Apple's built-in voices.** Verified empirically: `markers=0` on both
iOS 18.2 simulator and macOS 15, with and without SSML, with and without a delegate set.
The audio renders perfectly; the marker callback is simply silent. That overload appears
to exist for `AVSpeechSynthesisProvider` extensions, which *produce* markers rather than
consume them.

Markers arrive through the **delegate** instead — and, importantly, they fire during
`write`, not only during `speak`:

```swift
// apps/ios-aloud/Aloud/Sources/speech/speech-renderer.swift
@available(iOS 17.0, *)
func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    willSpeak marker: AVSpeechSynthesisMarker,
    utterance: AVSpeechUtterance
) {
    guard marker.mark == .word else { return }
    byteMarks.append((
        location: utteranceBase + marker.textRange.location,
        byteOffset: marker.byteSampleOffset,
        chunkBaseFrames: chunkBaseFrames
    ))
}
```

### Converting `byteSampleOffset` to time

It is a **byte** offset, so you need the format's bytes-per-frame:

```swift
let asbd = pcmBuffer.format.streamDescription.pointee
let bytesPerFrame = Double(asbd.mBytesPerFrame)   // 4 for Float32 mono
let seconds = Double(marker.byteSampleOffset) / bytesPerFrame / asbd.mSampleRate
```

Worked from a real run (Samantha, Float32 mono @ 22050 Hz, 4 bytes/frame):

| `byteSampleOffset` | ÷ 4 ÷ 22050 | word |
|---|---|---|
| 0 | 0.000 s | "The" |
| 10240 | 0.116 s | "quick" |
| 34816 | 0.395 s | "brown" |
| 62464 | 0.708 s | "fox" |

> **Gotcha.** Byte offsets **restart at zero for every `write` call.** If you render a
> long document in chunks, bank each mark against the running frame count at the start
> of its chunk or every paragraph will claim to begin at zero.

> **Gotcha.** Only `.word` markers are emitted for built-in voices — never `.sentence`,
> despite the enum. Sentence ranges have to come from `NLTokenizer` (§10).

### The fallback, for iOS 16 and voices that emit no markers

`willSpeakRangeOfSpeechString` (iOS 7+) announces a range but no audio position. Since
its callbacks interleave with the buffer callbacks on the same queue, the count of
frames handed over so far stands in for a timestamp:

```swift
func speechSynthesizer(_ s: AVSpeechSynthesizer,
                       willSpeakRangeOfSpeechString characterRange: NSRange,
                       utterance: AVSpeechUtterance) {
    let time = Double(framesWritten) / sampleRate
    frameMarks.append((location: utteranceBase + characterRange.location, time: time))
}
```

Measured against the byte-exact marks on the same utterance, this is accurate to about
**±12 ms** — good enough to ship, which is why it served Aloud before, but there is no
reason to estimate what the synthesiser will state.

### The four gaps that break naive highlighting

Speechify's own documentation warns about these, and they are all real here too:

1. **Gaps between text ranges** — words are not contiguous. Match with "the last mark at
   or before this offset", not containment.
2. **Gaps between times** — silence belongs to no word. Testing
   `start <= t < end` blinks the highlight off between *every* word. Take the last word
   that has *started*:

```swift
// apps/ios-aloud/Aloud/Sources/models/speech-marks.swift
func wordIndex(at time: TimeInterval) -> Int? {
    guard !words.isEmpty else { return nil }
    let ms = Int(time * 1000)
    guard ms >= words[0].startTime else { return nil }   // before the first word
    var low = 0, high = words.count - 1, found = 0
    while low <= high {
        let mid = (low + high) / 2
        if words[mid].startTime <= ms { found = mid; low = mid + 1 } else { high = mid - 1 }
    }
    return found
}
```

3. **The first word does not start at 0** — leading silence.
4. **Audio runs past the last word** — trailing silence. Measured: last word began at
   **4.006 s of 4.505 s** of audio.

---

## 6. The synthesiser's tokens are not your tokens

It keeps trailing punctuation ("south." as one token), splits some compounds, and skips
others. Never assume mark *n* is word *n*. Join on position, which degrades into holding
the previous highlight instead of losing sync:

```swift
while cursor < sorted.count, sorted[cursor].location <= word.start {
    lastTime = max(lastTime, sorted[cursor].time)
    cursor += 1
}
chunks[c].chunks[w].startTime = Int(lastTime * 1000)
```

---

## 7. Playback: `AVAudioEngine`, not `AVAudioPlayer`

`AVAudioPlayer.rate` **caps at 2×**. This class of app is judged at 3× and 4.5×, so it
is disqualified. Use a player node through a time-pitch unit, which stretches time while
holding pitch:

```swift
// apps/ios-aloud/Aloud/Sources/speech/prerendered-engine.swift
engine.attach(player)
engine.attach(timePitch)
engine.connect(player, to: timePitch, format: file.processingFormat)
engine.connect(timePitch, to: engine.mainMixerNode, format: file.processingFormat)
try engine.start()

timePitch.rate = 4.5   // AVAudioUnitTimePitch: 1/32 … 32
```

Seeking is scheduling a segment:

```swift
player.stop()
seekFrame = AVAudioFramePosition(startTime * sampleRate)
player.scheduleSegment(file, startingFrame: seekFrame,
                       frameCount: AVAudioFrameCount(file.length - seekFrame),
                       at: nil, completionCallbackType: .dataPlayedBack) { _ in … }
player.play()
```

**The key property.** Read position from the *player node*, which counts frames of the
source file consumed. That number stays in 1× file time no matter what `timePitch.rate`
is — the same clock the marks were written against — so highlighting needs no rate
compensation anywhere:

```swift
var currentTime: TimeInterval {
    var frames = seekFrame
    if let nodeTime = player.lastRenderTime, let playerTime = player.playerTime(forNodeTime: nodeTime) {
        frames += playerTime.sampleTime
    }
    return Double(frames) / file.processingFormat.sampleRate
}
```

> **Gotcha.** A `scheduleSegment` completion handler still fires for a segment you
> replaced by seeking. Guard it with a generation counter or playback "finishes" every
> time the user scrubs.

> **Gotcha.** Render at `AVSpeechUtteranceDefaultSpeechRate` **always**, so the timeline
> is in 1× time. Bake speed into synthesis and every speed change invalidates every mark.

---

## 8. Storage: encode, don't keep PCM

`AVAudioFile` encodes on write; the buffers still arrive as float and `processingFormat`
still matches them.

```swift
// apps/ios-aloud/Aloud/Sources/speech/speech-renderer.swift
static func encodingSettings(for format: AVAudioFormat) -> [String: Any] {
    [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: format.sampleRate,
        AVNumberOfChannelsKey: format.channelCount,
        AVEncoderBitRateKey: 48000,
    ]
}
```

Measured on the same 80 seconds of speech: **7.1 MB as float PCM → 557 KB as AAC**, a 13×
reduction with nothing audible lost. Renders are per document **and** per voice, so this
is the number that grows.

---

## 9. Background audio and the lock screen

```swift
try session.setCategory(.playback, mode: .spokenAudio, options: [.allowBluetooth, .allowAirPlay])
try session.setActive(true)
```

`.playback` keeps audio alive when the screen locks (with `UIBackgroundModes: [audio]` in
Info.plist). `.spokenAudio` tells the system this is speech, so it ducks and resumes like
a podcast rather than music.

Then `MPNowPlayingInfoCenter` for the lock-screen card and `MPRemoteCommandCenter` for
the buttons. Enable `changePlaybackPositionCommand` **only** for an engine that can
actually seek — a control that lies is worse than none.

Handle `AVAudioSession.interruptionNotification` or a phone call leaves you paused
forever.

---

## 10. The supporting cast

| Framework | Job | Note |
|---|---|---|
| `NLTokenizer` | sentence and word ranges | ICU-backed; the unit marks hang on |
| `NLLanguageRecognizer` | which language is this text | check the confidence, not just `dominantLanguage` |
| `Vision` | OCR a photographed page | observations arrive **unordered**; sort by `boundingBox.midY` descending (origin is bottom-left) then `minX` |
| `PDFKit` | text out of a PDF | `page.string` is empty for scans — that means "this is an image, go to OCR" |
| TextKit / `UITextView` | render and highlight | SwiftUI `Text` cannot hit-test to a character, so tap-to-seek is impossible with it |

Every offset in this pipeline is a **UTF-16 offset**, because `NSRange` is what
`AVSpeechSynthesizer` and `UITextView` both speak. Convert once, at the tokenizer:

```swift
static func utf16Offset(of index: String.Index, in text: String) -> Int {
    text.utf16.distance(from: text.utf16.startIndex,
                        to: index.samePosition(in: text.utf16) ?? text.utf16.startIndex)
}
```

---

## 11. `AVSpeechSynthesisProvider` — the other direction

An app extension that ships **your** voices to the whole system, so any app's
`AVSpeechSynthesizer` can use them. This is how a third-party TTS vendor puts its voices
in VoiceOver. It is the producer side of the marker API from §5 — and the likely reason
`toMarkerCallback:` exists at all. Out of scope for a reader, worth knowing exists.

---

## Next

`02-build-step-by-step.md` puts these in build order, with what to verify at each step.
