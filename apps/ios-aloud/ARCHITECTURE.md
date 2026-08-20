# Speechify's architecture, and how Aloud mirrors it

Speechify is a *listening app for written material*: you hand it a PDF, a web
page, an email or a photograph of a printed page, and it reads the result aloud
while highlighting each word as it is spoken. It won a 2025 Apple Design Award
in the Inclusivity category, and Apple's own write-up describes the product
surface — PDFs, EPUBs and web pages converted to audio that can be sped up,
slowed down, and played across devices.

None of the analysis below comes from Speechify's source. It comes from two
public artefacts that constrain the design more than any blog post would: the
documented shape of **their own TTS API**, which is what their clients consume,
and the set of things **iOS will and will not let a speech app do**. Between
them there is only one architecture available, and this document is the map of
it — followed by exactly which parts of it Aloud implements.

## 1. The problem that shapes everything

Playing synthesised speech is easy. `AVSpeechSynthesizer` does it in four lines.

The product is not that. The product is knowing, at the fourteen-second mark of
the audio, **which word that is** — because that is what powers the highlight,
the tap-a-word-to-jump-there gesture, the scrubber, and resuming tomorrow where
you stopped today. Every hard decision in an app of this class comes from that
single requirement.

There are exactly two ways to know it.

```
(a) ask the speaker, as it speaks        (b) get a table with the audio
    ─────────────────────────────            ────────────────────────────
    AVSpeechSynthesizer                      POST /v1/audio/speech
      └─ willSpeakRangeOfSpeechString          └─ audio + speech marks
           fires per word, live                     computed up front

    + starts instantly                       + seek anywhere, instantly
    + no storage                             + scrub, resume, tap-to-jump
    − no duration, no seeking                + speed is a playback setting
    − speed change = start again             − must wait for a render
    − position is unknowable while paused    − must store the audio
```

Speechify's API tells you which one they chose, because it is the one they sell.

## 2. Speech marks: the artefact the whole app is built on

Speechify's TTS API returns **speech marks** with every synthesis request — a
mapping between time and text, documented as enabling "text highlighting during
playback, precise audio seeking by text position … and synchronization between
text and audio". The schema is two nested types:

```
SpeechMarks (a sentence / paragraph)      NestedChunk (a word)
  start        character index              start        character index
  end          character index              end          character index
  start_time   milliseconds                 start_time   milliseconds
  end_time     milliseconds                 end_time     milliseconds
  value        the text                     value        the text
  chunks       [NestedChunk]  ────────────► type         "word"
```

Two indices per unit — one into the *text*, one into the *audio* — is the entire
trick. Highlighting is a lookup in one direction, tap-to-seek a lookup in the
other, and both are `O(log n)` over a sorted array.

The documentation's list of gotchas is worth more than the schema, because each
one is a bug you would otherwise ship:

- **There are index gaps between words**, so match with `>=` rather than
  containment.
- **There are timing gaps too** — silence that belongs to no word. Naively
  testing `start_time <= t < end_time` blinks the highlight off between every
  single word.
- **The first word's `start_time` is not 0** (leading silence), and the parent
  chunk's `end_time` runs past the last word's (trailing silence).
- SSML-escaped characters come back escaped, so text and marks can disagree
  about what a character even is.

Marks arrive from batch synthesis (`POST /v1/audio/speech`) or from streaming
(`POST /v1/audio/stream/with-timestamps`). Plain streaming
(`POST /v1/audio/stream`) returns raw chunked audio for playback that starts
before generation finishes — a 20,000-character limit against 2,000 for the
batch endpoint, aimed at "read-aloud features, long articles, and interactive
playback".

## 3. The pipeline every app of this class is forced into

```
   ┌────────── import ───────────┐
   │ PDF   web   photo   paste   │   the only layer that knows about formats
   └──────────────┬──────────────┘
                  ▼
        plain text, normalised          ← hyphen joins, wrap joins, entity
                  │                       decoding, boilerplate stripped
                  ▼
        sentence + word tokenizer        ← character ranges, no timing yet
                  │
                  ▼
   ┌──────── synthesis ──────────┐
   │  audio  +  speech marks     │   cloud call, or a local synthesiser
   └──────────────┬──────────────┘
                  ▼
        cache: audio ∥ marks             ← one unit, keyed by document + voice
                  │
        ┌─────────┴──────────┐
        ▼                    ▼
   player clock         highlight lookup
   (file time)          (time → word → sentence)
        │                    │
        └─────────┬──────────┘
                  ▼
        reading position, persisted as a *character* offset
```

The details that are not obvious until you build it:

**Import is the only format-aware layer.** Past it, a scanned page and a pasted
paragraph are the same object. This is why "add EPUB support" is a day's work in
an app shaped like this and a rewrite in one that isn't.

**Normalisation is not cosmetic — it is a correctness requirement.** PDF text
extraction hard-wraps at the column and hyphenates across lines; OCR emits one
observation per *printed* line, in no reliable order. Feed either straight to a
sentence tokenizer and it splits mid-sentence, which corrupts every mark that
follows. The joins have to happen before tokenizing, not after.

**Position is stored as a character offset, never a word index or a timestamp.**
Word indices and timestamps are both properties of one particular render in one
particular voice. Character offsets are a property of the text, so switching
voices — which throws away the entire timeline — keeps your place.

**Audio and marks are one cache entry.** A timeline against different audio is
worse than no timeline. They are written and deleted together, keyed by document
*and* voice, and both are derived data: losing the cache costs a re-render, never
a document.

**Speed is not a synthesis parameter.** If marks are written at 1× and the player
stretches time underneath them, then 3× is a slider. If speed is baked into
synthesis, every change re-renders and every mark is invalidated. This one
decision is why Speechify can offer 4.5× as a casual control.

## 4. What Aloud implements

Aloud is a SwiftUI app (iOS 17+) that runs the whole pipeline **with no
network and no account**. That is a hard constraint, not an accident of scope:
nothing in the speech path may acquire a server dependency. The only outbound
connection in the app is `URLSession` in `text/article-extractor.swift`,
fetching a page the user pasted. The substitution is at exactly one box in the diagram:
where Speechify calls a cloud voice and receives audio plus marks, Aloud
manufactures both locally.

### Generating speech marks offline

`AVSpeechSynthesizer.write(_:toBufferCallback:)` hands over PCM buffers instead
of playing them, and the synthesiser announces each word as it goes. Pairing the
two gives the same artefact the API returns. That is the whole of
`speech/speech-renderer.swift`, which takes the announcement from whichever of
two sources is available:

1. **`willSpeak(marker:)`** (iOS 17+) delivers an `AVSpeechSynthesisMarker`
   carrying a text range *and* a `byteSampleOffset` into the audio being written —
   exactly the pair a cloud API returns. Exact, so it wins.
2. **`willSpeakRangeOfSpeechString`** plus a running frame count, for iOS 16 and
   for voices that announce ranges but emit no markers. Its callbacks interleave
   with the buffers on the same queue, so the frames handed over so far stand in
   for a timestamp. Measured against (1), accurate to about ±12 ms.

Two things here are not what the headers imply, both established by probe rather
than by reading:

- The `toMarkerCallback:` overload of `write` looks like the intended route and
  **never fires for Apple's built-in voices** — verified silent on iOS 18.2 and
  macOS 15, with and without SSML. Markers reach the app through the delegate.
- Only `.word` marks are emitted, never `.sentence`, so sentence ranges still
  come from `NLTokenizer`.

`byteSampleOffset` restarts at zero on every `write` call, so each mark is banked
against the frame count at the start of its chunk.

Measured on the bundled 261-word sample (`Karen`, iPhone 16 Plus simulator):

| | |
|---|---|
| Render time | ~4 s for 1:20 of audio |
| Marks recovered | one per spoken token, monotonic, byte-exact |
| Last word starts at | 4.006 s of 4.505 s (in the probe passage — the documented trailing silence, exactly as Speechify warns) |
| Cache size | 557 KB AAC — the raw float PCM the synthesiser emits would be 7.1 MB |

The synthesiser's tokens are **not** the tokenizer's tokens: it keeps trailing
punctuation, splits some compounds and skips others. Marks are therefore joined
onto words by "the last mark that began at or before this word", which degrades
into holding the previous highlight rather than losing sync.

### Both architectures, behind one screen

`SpeechEngine` has two implementations, and Settings → Playback engine switches
between them live. This is the demo's actual point: the same document, the same
reader UI, and you can watch what the up-front render buys.

| | `PrerenderedEngine` (default) | `LiveEngine` |
|---|---|---|
| Model | render to AAC + marks, then play | speak straight from the synthesiser |
| Start | waits for the render | instant |
| Scrubber | yes, real audio position | replaced by "% read" |
| Tap a word | seeks there | seeks there, but by restarting speech |
| Speed change | slider, no interruption | stops and re-speaks from the current word |
| Speed ceiling | 4.5× via `AVAudioUnitTimePitch` | approximate, `AVSpeechUtterance.rate` is a 0…1 scale with no documented mapping to multiples |
| Lock screen | full timeline | play/pause only |

The rendered path is `AVAudioPlayerNode → AVAudioUnitTimePitch → mixer`, not
`AVAudioPlayer`, for one reason: `AVAudioPlayer.rate` tops out at 2×, and this
class of app is judged at 3× and 4×. Position is read from the **player node**,
which counts frames of the source file consumed — that number stays in 1× file
time whatever the time-pitch rate is, so it needs no rate compensation to line up
with marks written at 1×.

### Voice cloning, without a server

The one feature on Speechify's list that genuinely needs a backend elsewhere is
voice cloning. On iOS it does not: **Personal Voice** banks a model from
recordings the user makes in Settings → Accessibility → Personal Voice, entirely
on the device, and an app may ask to use it via
`AVSpeechSynthesizer.requestPersonalVoiceAuthorization`. Authorised voices then
appear in `speechVoices()` carrying the `.isPersonalVoice` trait.

It comes with a restriction that lands squarely on this app's architecture:

> **A Personal Voice cannot be written to a file.** `AVSpeechSynthesizer.write`
> refuses it — "Cannot use AVSpeechSynthesizerBufferCallback with Personal
> Voices, defaulting to output channel" — and speaks it aloud instead of
> delivering buffers. Deliberately: a file would be a copy of someone's cloned
> voice.

So Personal Voice **cannot be pre-rendered**, and therefore cannot be scrubbed.
That is not a bug to route around, it is a property of the voice, so it is
modelled as one — `AVSpeechSynthesisVoice.canPrerender` — and resolved once, in
`EngineKind.resolved(preference:for:)`. Selecting a Personal Voice silently
falls back to the live engine, the reader explains why rather than letting the
missing scrubber read as a fault, and the renderer refuses such a voice up front
instead of awaiting buffers that will never arrive.

This is the clearest vindication of having built two engines: the second one was
not a demo device, it turned out to be the only way to play a whole class of
voice.

### The rest of the pipeline

- **Import** — paste, web link, PDF, photo. `ArticleExtractor` strips a page to
  its prose (block-level tags become paragraph breaks *before* tags are dropped,
  so sentences from different blocks can't fuse); `PDFImporter` rejoins
  hyphenated line wraps; `OCRImporter` sorts Vision's observations into reading
  order — bottom-left origin, so larger *y* is higher on the page — then rejoins
  wrapped lines.
- **Language detection** at import (`NLLanguageRecognizer`), with voice choice
  stored **per language**. Without this, an English article on a device set to
  Chinese is read by a Chinese voice — which is what the first build did.
- **Reading surface** is a `UITextView`, not SwiftUI `Text`: it hit-tests to a
  character index (tap-to-seek) and its text storage can be edited in place, so
  moving the highlight touches two short ranges instead of re-laying out the
  document at 20 Hz.
- **Auto-scroll follows the sentence, not the word**, keeping it a third of the
  way down the screen. Following the word makes the page twitch.
- **Skip is by sentence**, not by ±15 s. Text has structure that audio doesn't,
  and "again, from the top of that sentence" is what a listener who missed
  something actually wants.
- **Background audio** via `.playback` / `.spokenAudio`, `MPNowPlayingInfoCenter`
  and remote commands; the scrubbing command is enabled only for the engine that
  can honour it.

## 5. What is deliberately not here

Everything in this list is a *product* decision of Speechify's, not an
architectural one, and none of it changes the pipeline above:

- **Cloud voices** — 1,000+ voices in 60+ languages. Aloud uses whatever voices
  the device has, and says so: the voice picker names the quality tier and tells
  the user when a language has nothing but the compact voices installed, since
  the free Enhanced/Premium downloads are the single biggest quality win
  available to a local-only app. Adding a cloud engine is one more
  `SpeechEngine`, and it is the *easier* implementation, because the API hands
  over the marks this app has to manufacture.
- **Cloud voice cloning** — answered locally by Personal Voice, above.
- **Cross-device library sync**, accounts, subscriptions.
- **Streaming-while-rendering.** A real client plays the first paragraph from
  the live path while the rest renders behind it; Aloud renders the whole
  document first and shows an honest percentage. The seam for it exists — two
  engines already implement one protocol.
- **EPUB, Google Docs, email ingest**, and the AI layer (summarise, chat, voice
  notes) that Speechify has grown on top of the reader.

## See also

- **[`docs/ios-speech/`](../../docs/ios-speech/README.md)** — the iOS speech stack API by
  API, and the thirteen-step build order, both with code. Start there to build one of
  these; this document is the architecture analysis that explains *why* it is shaped
  this way.

## Sources

- [Speechify API — speech marks](https://docs.speechify.ai/tts/text-to-speech/features/speech-marks)
- [Speechify API — streaming TTS guide](https://docs.speechify.ai/build/streaming-tts-guide)
- [Apple Newsroom — 2025 Apple Design Award winners](https://www.apple.com/newsroom/2025/06/apple-unveils-winners-and-finalists-of-the-2025-apple-design-awards/)
- [Apple Developer — how Speechify is evolving into a hands-free AI assistant](https://developer.apple.com/news/?id=xjifig9f)
- [Speechify on the App Store](https://apps.apple.com/us/app/speechify-voice-ai-assistant/id1209815023)
- [WWDC23 — Extend Speech Synthesis with personal and custom voices](https://developer.apple.com/videos/play/wwdc2023/10033/)
- [`PersonalVoiceAuthorizationStatus`](https://developer.apple.com/documentation/avfaudio/avspeechsynthesizer/personalvoiceauthorizationstatus-swift.enum)
