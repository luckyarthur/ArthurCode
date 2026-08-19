# Aloud — a listening app for anything you can read

A SwiftUI app (iOS 17+) built to the architecture a text-to-speech reader like
Speechify is forced into: import anything, reduce it to plain text, synthesise
it, and keep a table of **speech marks** saying when each word is spoken — so
the highlight, the scrubber and tap-a-word-to-jump-there are all lookups in one
index.

`ARCHITECTURE.md` is the analysis — what that architecture is, why the problem
forces it, and which parts of it this app implements. Read that first; this file
is how to run the thing.

No network, no account, no API key. Voices come from the device.

## Run it

```bash
cd apps/ios-aloud && xcodegen generate && open Aloud.xcodeproj
```

`Aloud.xcodeproj` is generated from `project.yml` (`brew install xcodegen`) and
is gitignored — regenerate after adding files. From the command line:

```bash
cd apps/ios-aloud && xcodebuild -project Aloud.xcodeproj -scheme Aloud -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 16 Plus' -derivedDataPath build build
```

## What to try

The library starts with two documents. Open **How Aloud works** — it renders in
a few seconds, then:

1. **Play.** The spoken word is lit, its sentence is tinted, and the page
   follows the sentence.
2. **Tap any word.** Playback jumps there, mid-sentence, instantly.
3. **Drag the scrubber.** The highlight lands wherever you drop it.
4. **Change speed** to 3× or 4.5×. Nothing re-renders and the pitch holds — the
   marks were written in 1× time and the player stretches time under them.
5. **Settings (`AA`) → Playback engine → Live.** Same document, same screen, no
   render wait — and now the scrubber is gone, because there is no audio object
   to seek in. That contrast is the point of the app.

Add your own material with **+**: paste text, fetch a web page, open a PDF, or
pick a photo of a printed page and let Vision read it.

## Layout

```
Aloud/Sources/
  aloud-app.swift        entry only
  models/                Document, the library store, speech marks, cache, settings
  text/                  tokenizer, and one importer per source format
  speech/                the SpeechEngine protocol and its two implementations
  views/                 library, reader, transport, sheets
```

- `models/speech-marks.swift` is the schema everything else is built on, shaped
  after Speechify's own `SpeechMarks` / `NestedChunk`.
- `speech/speech-renderer.swift` is where marks are manufactured offline.
- `speech/speech-engine.swift` is the seam a cloud voice would slot into.

## Notes

- **Voices.** iOS ships compact voices; Enhanced and Premium ones sound markedly
  better and install under Settings → Accessibility → Spoken Content → Voices.
  Aloud detects each document's language, remembers a voice per language, and
  tells you when a language has nothing but the basic voices installed.
- **Personal Voice** (iOS 17+, recent devices) appears at the top of the voice
  picker once you have banked one in Settings → Accessibility → Personal Voice
  and allowed Aloud to use it. Apple forbids writing a Personal Voice to a file,
  so it plays through the live engine — instant start, no scrubbing. Aloud
  switches engines for you and says why.
- **Storage.** Renders are cached per document *and* voice as AAC — roughly
  0.4 MB a minute. Settings shows the total and clears it. They are derived data;
  deleting them costs a re-render and nothing else.
- **The simulator** has few voices installed and renders slower than a device.
- `scripts/aloud_icon.py` redraws the app icon.
