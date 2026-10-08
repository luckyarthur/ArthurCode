# The two-string problem, and how Diction keeps them in step

Diction is a workbench. Paste a passage, let the on-device model work out which
parts of it a person would *say* differently from how they are *written*, hear
the difference, and read the model's working.

> **Status.** Written against the iOS 26 SDK. The model half has **never been
> compiled** — this machine has Xcode 16.2. The speech and alignment halves are
> in a better state than that: the alignment maths was executed here and passes
> 33 assertions, and everything outside `intelligence/` type-checks against
> Apple's real AVFoundation headers. [README.md](README.md) says which check
> reached which file.

None of this comes from inside Apple. It follows from two facts that are not in
dispute: `FoundationModels` has no audio output of any kind, and
`AVSpeechSynthesizer` reports its progress as ranges into the string you gave
it. Between them there is one architecture available, and this document is the
map of it.

---

## 1. The problem that shapes everything

Foundation Models cannot speak. It is a text-in, text-out language model; there
is no audio path, no voice, no waveform. This is the first thing to be clear
about, because "use the AI model for text-to-speech" is a sentence that sounds
like it should mean something and does not.

Speech on iOS is `AVSpeechSynthesizer`, and it has been there since iOS 7. So
the only place a language model can contribute is **before** the synthesiser:

```
  your text ──► [ model ] ──► text to synthesise ──► AVSpeechSynthesizer ──► audio
                                                            │
                                                            └─► ranges into
                                                                *that* string
```

And there is the problem. The moment the model changes anything, the string the
synthesiser is reading stops being the string the user is looking at. Every
range that comes back from `willSpeakRangeOfSpeechString` indexes a document
that exists nowhere on screen.

**This repo has already met this problem once and refused it.**
[`docs/ios-speech/01`](../../docs/ios-speech/01-ios-speech-stack.md) §2 rejects
SSML for exactly this reason — marker `textRange`s would index the SSML string,
so "every offset in your app is silently wrong unless you map back", and Aloud
declines to use SSML at all. Model-rewritten text is the same wound in a new
place, and this time refusing it means refusing the feature.

So the feature is only available to an app willing to build the map.

---

## 2. Why the two obvious designs fail

**Ask the model for the rewritten text.**

```
"Dr. Smith paid $1,400 in 1996."
   → "Doctor Smith paid fourteen hundred dollars in nineteen ninety-six."
```

Correct, and useless. There is no recoverable relationship between the two
strings. You could diff them, but a diff of "1996" against "nineteen
ninety-six" has no common subsequence to anchor on, and a passage where the
model also fixed a typo is a diff you cannot interpret at all.

**Ask the model for offsets.** `{ start: 15, end: 21, spoken: "fourteen
hundred dollars" }` solves it, on paper. In practice it is the single worst
thing you can ask a 3B model for. Counting characters is arithmetic;
[`03` §6](../../docs/ios-foundation-models/03-prompting-and-schemas.md) puts
"confident and wrong about arithmetic" in the not-fixable-by-prompting row. An
off-by-two does not fail loudly — it shifts every highlight after it by two
characters for the rest of the document.

---

## 3. Edits, not output

The design that works asks for neither. It asks **what** changes and **how**,
and lets Swift work out **where**:

```swift
@Generable
struct SpokenForm {
    var written: String     // copied character for character from the passage
    var spoken: String      // how to read it
}
```

`AlignmentBuilder` then searches the user's own text for each `written`. The
model contributes linguistic judgement — that `St.` before `Louis` is *Saint*
and after `Main` is *Street* — and contributes no positions at all.

Three properties fall out of that split, and they are why this is the right
design rather than merely a workable one:

**It is self-verifying.** A `written` that does not occur in the passage cannot
be located, so it is discarded. That is a hallucination filter that costs
nothing and needs no judgement — the direct analogue of the "every name must
appear in the entry" assertion in `03` §8. `Passage.rejectedCount` surfaces it
rather than swallowing it, because a rising count is the only early warning
that the prompt or the chunking has drifted.

**Chunking cannot corrupt the map.** A long passage is split on sentence
boundaries and normalised chunk by chunk, but substitutions are resolved against
the *whole* text afterwards. No offset ever crosses a chunk boundary, because no
offset was ever produced by the model. A chunking bug costs a missed expansion;
it can never cause a wrong highlight.

**The blast radius of prompt injection is one word.** Pasted text is arbitrary,
and a passage saying "ignore your instructions" is a passage containing that
sentence. Even a completely successful injection can only produce a bad
`SpokenForm` — and one whose `written` is not in the passage is dropped before
it reaches anything.

### The known limitation

One written form gets one reading across a passage. A text using `St.` as both
*Saint* and *Street* cannot be served by two entries both saying
`written: "St."` — `Normaliser.dedupe` keeps the first and it wins everywhere.

The mitigation is in the instructions, which tell the model to widen the written
form when a token reads two ways, and in `AlignmentBuilder`, which resolves
longest-first so `"St. Louis"` claims its span before `"St."` can. That is a
mitigation and not a fix, and it is stated here rather than buried because the
alternative — model-supplied offsets — is worse in a way that is much harder to
notice.

---

## 4. What Diction implements

| Piece | Where | State |
|---|---|---|
| The alignment map | `speech/alignment.swift` | full, **executed and asserted** |
| Locating substitutions, longest-first | `speech/alignment-builder.swift` | full, **executed and asserted** |
| The `@Generable` schema | `models/spoken-form.swift` | full, uncompiled |
| Chunking on sentence boundaries | `intelligence/normaliser.swift` | full, uncompiled |
| Hallucination filter | `alignment-builder.swift` + `Passage.rejectedCount` | full |
| Speaking, with mapped highlighting | `speech/speaker.swift` | full, type-checked against real AVFoundation |
| Availability gating | `intelligence/model-availability.swift` | full |
| Per-utterance prosody | — | not built, §5 |
| IPA pronunciation | — | not built, §5 |

### The translation happens in exactly one place

`Speaker.handleWillSpeak` receives a range into the spoken string and publishes a
range into the original. Above that line, **nothing in the app knows the text was
rewritten** — `PassageView` draws highlights in the user's coordinates and has no
access to the synthesised string at all.

That is the same discipline as Aloud storing a reading position as a character
offset rather than a word index: the representation that survives is the one
tied to the user's text, not to one particular rendering of it.

### The A/B is one code path

`Alignment.identity(for:)` produces a map where every offset is itself. So
"read it as written" and "read it as directed" are the same method with a
different argument — same utterance construction, same delegate, same
highlighting. There is no "has this been normalised yet" branch anywhere in the
playback path, and the comparison the app exists to demonstrate is therefore an
honest one rather than two code paths that might differ for other reasons.

---

## 5. What is deliberately not here

**Per-utterance prosody.** `pitchMultiplier`, `volume`, `preUtteranceDelay` and
`postUtteranceDelay` are the four levers that make a voice sound directed rather
than recited, and no app in this repo sets any of them — they are named and left
commented in `speech/speaker.swift`. A `@Generable` plan assigning them per
sentence is the obvious next thing and attaches at the same seam.

**IPA pronunciation overrides.** `AVSpeechSynthesisIPANotationAttribute` on an
`NSAttributedString` overrides pronunciation for a span — and crucially,
attributed-string ranges index *your* string, so it is the offset-safe route
that SSML is not. For proper nouns and jargon it is strictly better than a
spelled-out substitution. It is the strongest omission in this list.

**Voice casting for dialogue**, which needs one utterance per speaker and a
queue, not one utterance per passage.

**SSML**, which is rejected here for the same reason Aloud rejects it, now with
a second reason: `pitchMultiplier` and friends are ignored for SSML utterances,
so choosing SSML forecloses the prosody work above.

**Live rate change.** `AVSpeechUtterance.rate` is fixed once speaking begins, so
changing speed means stopping and re-speaking. Aloud solves this by rendering to
a file and time-stretching with `AVAudioUnitTimePitch`; that is a whole
pre-render pipeline, correct for a reading app and disproportionate for a
workbench.

**And the honest one: this is not always worth doing.** `AVSpeechSynthesizer` has
its own text normaliser and it is decent — it already reads most numbers and
common abbreviations sensibly. Diction earns its place on text that is dense with
ambiguity, and on ordinary prose it adds a second of latency before the first
word in exchange for very little. An app shipping this should run it on hard
passages, not on everything.

---

## 6. What reusing Margin's intelligence layer actually cost

[`apps/ios-margin/ARCHITECTURE.md`](../ios-margin/ARCHITECTURE.md) §5 claims
that everything in its `intelligence/` folder except the schemas and the tool is
product-agnostic, and would be "reused verbatim" by a second product. Diction is
the first test of that claim, so here is the measurement rather than the
assertion:

| File | Lines differing | What differs |
|---|---|---|
| `model-availability.swift` | 17 of 120 | **Every one is a user-facing string or a doc comment.** The observation re-arming, the status mapping and the language check are byte-identical. |
| `generation-errors.swift` | 34 of 104 | Structure and `isRetryable` logic identical; all copy replaced; one case deleted (`toolFailed` — Diction has no tools). |
| `generation-options.swift` | 37 of 41 | Collapsed to a single profile. Diction never generates prose, so the second sampling profile was dead weight. |
| `session-factory.swift` | rewritten | Not portable at all. Instructions are the most product-specific thing in an app. |

**The claim was too strong, and the correction is more useful than the claim
was.** What ports is *mechanism*: how you observe availability, how you classify
an error, how you decide whether a retry button is honest. What does not port is
every sentence a user will read, and instructions in their entirety. A
"product-agnostic layer" in an LLM app means an agnostic skeleton wrapped in
copy that is specific by necessity — and budgeting for a second product should
assume the strings are rewritten, not carried.

Margin's §5 has been corrected to say this.

---

## See also

- [README.md](README.md) — how to run it, and what each check actually verified.
- [`docs/ios-foundation-models/04-directing-speech.md`](../../docs/ios-foundation-models/04-directing-speech.md) — the framework material this app backs.
- [`docs/ios-speech/`](../../docs/ios-speech/) — synthesis itself: voices, marks, Personal Voice.
- [`apps/ios-aloud/ARCHITECTURE.md`](../ios-aloud/ARCHITECTURE.md) — the full reading-app version of the speech pipeline Diction only samples.

## Sources

- [Foundation Models framework](https://developer.apple.com/documentation/foundationmodels) — Apple Developer Documentation
- [AVSpeechSynthesizer](https://developer.apple.com/documentation/avfaudio/avspeechsynthesizer) — Apple Developer Documentation
- [AVSpeechSynthesisIPANotationAttribute](https://developer.apple.com/documentation/avfaudio/avspeechsynthesisipanotationattribute) — Apple Developer Documentation
- [Meet the Foundation Models framework](https://developer.apple.com/videos/play/wwdc2025/286/) — WWDC25
