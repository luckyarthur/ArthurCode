# Diction — working out how text should be read

Paste a passage. The on-device model works out which parts of it a person would
*say* differently from how they are *written* — `$1,400` as "fourteen hundred
dollars", `St. Louis` as "Saint Louis" but `Main St.` as "Main Street" — and
`AVSpeechSynthesizer` reads the result. Hear it both ways, and read the model's
working.

No network, no account, no key. The model runs on the phone and so does the
voice.

[ARCHITECTURE.md](ARCHITECTURE.md) is the analysis — why rewriting text for
speech creates two strings, why the obvious ways of relating them both fail, and
what falls out once you stop asking the model for positions. Read that first;
this file is how to run the thing.

## What has actually been verified

Written against the **iOS 26 SDK**, on a machine with Xcode 16.2 and the iOS
18.2 SDK. That means different files are in genuinely different states, and
lumping them together as "unverified" would be inaccurate in both directions:

| Tier | Files | What was done |
|---|---|---|
| **Executed** | `speech/alignment.swift`, `speech/alignment-builder.swift` | Compiled and **run** here against 33 assertions — the worked example, the `St. Louis` / `Main St.` trap, repeated needles, hallucinated substitutions, empty needles, emoji and accented text, boundary-crossing queries, head/tail substitutions, deletions, and out-of-range lookups. All pass. |
| **Type-checked against Apple's real headers** | the other 12 non-model files, including `speech/speaker.swift` and all views | `AVFoundation`, `SwiftUI`, `NaturalLanguage` and `UIKit` are all present in the 18.2 SDK, so these compile against the actual frameworks. This caught one real bug: `underlineColor` on an `AttributedString` resolves to the UIKit attribute scope and takes a `UIColor`, not a SwiftUI `Color`. |
| **Type-checked against a stub** | the 6 files importing `FoundationModels` | A hand-written stub of the framework's surface. Proves internal consistency; proves nothing about whether the stub matches Apple's SDK. |
| **Not done** | all of it | Compiled against the real `FoundationModels`; run on a device or simulator. |

Also verified: `xcodegen generate` passes with all 20 sources in the target, and
every file passes `swiftc -parse`.

**The useful consequence:** the part most likely to contain a bug — UTF-16
offset arithmetic across substitutions of different lengths — is the part that
was actually executed. The part that could not be executed is mostly schema
declarations and a `respond` call.

## Run it

Needs **Xcode 26** and an iPhone 15 Pro or newer with Apple Intelligence on. On
an Apple Silicon Mac running macOS 26 with Apple Intelligence enabled, the
simulator borrows the host's model.

```bash
cd apps/ios-diction && xcodegen generate && open Diction.xcodeproj
```

`Diction.xcodeproj`, `Diction/Info.plist` and `build/` are generated and
gitignored — edit [`project.yml`](project.yml) and regenerate.

## What to try

1. **Open "The same abbreviation, twice" and tap "Work out how to read this".**
   You want `St. Louis` → "Saint Louis" and `Main St.` → "Main Street" in the
   same passage. That single contrast is the entire argument for spending a
   language model on this rather than a lookup table.
2. **Play it both ways.** "As written" and "As directed" are the same code path
   — the first is handed an `Alignment.identity`, where every offset is itself.
   Any difference you hear is the text, not the plumbing.
3. **Watch the highlight while it reads a substitution.** The voice says
   "fourteen hundred dollars"; the highlight sits on `$1,400`, all six
   characters, for the whole phrase. That is the alignment map working — there
   is no sub-token correspondence to be had, so it widens to the token rather
   than lying about which part is being read.
4. **Open "The working".** Every substitution, plus a count of proposals that
   were discarded because their text does not occur in the passage. A few is
   normal; a lot means something has drifted.
5. **Paste something long.** Past ~1,200 characters it splits on sentence
   boundaries and the progress bar goes determinate. Substitutions are still
   resolved against the whole passage afterwards, so a chunk boundary cannot
   produce a wrong highlight — only a missed expansion.
6. **Turn Apple Intelligence off.** The passage still reads, using the
   synthesiser's own normalisation. This app degrades better than most: you lose
   quality on hard text, not the feature.

## Layout

```
Diction/Sources/
  models/
    spoken-form.swift       the @Generable schema — the whole idea
    passage, passage-store, sample-passages, settings
  intelligence/             ported from apps/ios-margin — see ARCHITECTURE §6
    model-availability, session-factory, generation-options, generation-errors
    normaliser.swift        the model call, plus chunking
  speech/
    alignment.swift         the map between written and spoken
    alignment-builder.swift where substitutions are located
    speaker.swift           AVSpeechSynthesizer, and the one line that translates
    voice-catalog.swift
  views/
    passage-list, passage, substitution-inspector, unavailable, theme
```

Three files carry the weight.
[`models/spoken-form.swift`](Diction/Sources/models/spoken-form.swift) is the
schema, and the reason the app works at all.
[`speech/alignment-builder.swift`](Diction/Sources/speech/alignment-builder.swift)
is where the arithmetic lives — deliberately in Swift, never in the model.
[`speech/speaker.swift`](Diction/Sources/speech/speaker.swift) contains the
single line that translates a synthesiser range into a range in the user's own
text, which is the only place in the app that knows the two strings differ.

## Notes

- **Deliberately smaller than Aloud.** Live speech only, no pre-rendering, no
  `AVAudioEngine`, no library, no import formats, no speech marks beyond
  `willSpeakRangeOfSpeechString`. All of that exists in
  [`apps/ios-aloud`](../ios-aloud); rebuilding it here would bury the one idea.
- **A consequence of that:** rate changes need a stop and re-speak, because
  `AVSpeechUtterance.rate` is fixed once speaking starts. Aloud's answer is
  `AVAudioUnitTimePitch` over rendered audio, which needs the pre-render
  pipeline this app does not have.
- **The four prosody levers are named and unused** in `speaker.swift` —
  `pitchMultiplier`, `volume`, `preUtteranceDelay`, `postUtteranceDelay`. They
  are the raw material for model-directed *delivery*, which is scoped out. See
  ARCHITECTURE §5.
- `SWIFT_VERSION` is 5.0 for the same reason as Margin: strict concurrency is
  right for a new app, but until this compiles it would bury real API mistakes
  under actor isolation errors.
