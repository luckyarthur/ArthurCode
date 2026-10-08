# Directing speech with the model

Foundation Models and text-to-speech, and what "customise the voice" actually
means on iOS. Read after [`01`](01-foundation-models-stack.md); it assumes you
know what `@Generable` does.

> **Provenance.** Code is lifted from [`apps/ios-diction`](../../apps/ios-diction).
> Unusually for this set, a third of it was **executed**: the alignment maths in
> §5 was compiled and run here against 33 assertions, and everything outside
> `intelligence/` type-checks against Apple's real AVFoundation headers. Only
> the six files importing `FoundationModels` are stub-checked. The app's
> [README](../../apps/ios-diction/README.md) has the per-file breakdown.

---

## 1. Foundation Models does not do text-to-speech

It cannot speak. There is no audio output, no voice, no waveform, no
`synthesize` call. It is a text-in, text-out language model.

Speech on iOS is **`AVSpeechSynthesizer`**, which has been there since iOS 7 and
is covered in [`docs/ios-speech/`](../ios-speech/). The two frameworks share
nothing and do not know about each other.

So there is exactly one place a language model can contribute, and it is
upstream:

```
  your text ──► [ model ] ──► text to synthesise ──► AVSpeechSynthesizer ──► audio
                                                            │
                                                            └─► ranges into
                                                                *that* string
```

Everything in this document is about that arrow, and about the problem the
arrow creates. The model does not make the voice; it decides what the voice is
given.

---

## 2. The vocal levers, and the ones nobody uses

Before the model: this is what "customise the voice" means on iOS, in
descending order of how much difference it makes.

**Which voice.** By far the largest lever, and the one most apps get wrong by
never mentioning it. `.default` voices are noticeably synthetic; `.enhanced` and
`.premium` are free downloads and dramatically better. Most people never learn
they exist, judge your app by the compact voice, and leave.

```swift
// apps/ios-diction/Diction/Sources/speech/voice-catalog.swift
static func bestQualityIsCompact(forLanguage language: String) -> Bool {
    let best = AVSpeechSynthesisVoice.speechVoices()
        .filter { $0.language.hasPrefix(String(language.prefix(2))) }
        .map(\.quality.rank)
        .max()
    return (best ?? 1) <= 1
}
```

There is no public API to trigger that download — only to notice it has not
happened and send the user to Settings. Aloud's `voice-catalog.swift` is the
fuller treatment; `docs/ios-speech/01` §3 and §4 cover voices and Personal Voice
properly.

**The four per-utterance properties.** These are the prosody controls, and
**no app in this repo sets any of them**:

| Property | Range | What it does |
|---|---|---|
| `rate` | 0…1, default `AVSpeechUtteranceDefaultSpeechRate` | Speed. Fixed once speaking starts. |
| `pitchMultiplier` | 0.5…2.0 | Raises or lowers the voice |
| `volume` | 0…1 | Per-utterance level |
| `preUtteranceDelay` / `postUtteranceDelay` | seconds | Silence around this utterance — how you get a *beat* before a punchline |

Diction names them and leaves them alone, which is a scoping decision rather
than an oversight:

```swift
// apps/ios-diction/Diction/Sources/speech/speaker.swift
        let utterance = AVSpeechUtterance(string: alignment.spoken)
        utterance.voice = voice
        utterance.rate = rate
```

> **Gotcha.** `rate` is fixed for the life of an utterance. There is no
> `utterance.rate = 2.0` mid-sentence — changing speed means stopping and
> re-speaking, which loses your place. Aloud avoids this by rendering to a file
> and time-stretching with `AVAudioUnitTimePitch`, which holds pitch constant
> while changing tempo. That is a whole pre-render pipeline, and it is the price
> of a speed slider that works.

**The two ways to say more than plain text.** This is where it gets
interesting, and where one of the two options is a trap.

```swift
// SSML — iOS 16+. Failable: returns nil on invalid markup.
AVSpeechUtterance(ssmlRepresentation: "<speak>Hello <break time=\"500ms\"/> there.</speak>")

// Attributed string — the offset-safe route.
AVSpeechUtterance(attributedString: attributed)
```

> **The gotcha that decides your architecture.** With SSML, the ranges the
> synthesiser reports index **the SSML string**, not your text — so every offset
> in your app is silently wrong unless you map back through the markup. SSML also
> causes `pitchMultiplier` and friends to be **ignored**. Attributed strings have
> neither problem: their ranges index your plain string, and the prosody
> properties still apply. `docs/ios-speech/01` §2 is where Aloud rejects SSML on
> these grounds, and the rejection stands.

The attribute worth knowing is **`AVSpeechSynthesisIPANotationAttribute`**,
which overrides pronunciation for a span using IPA. For proper nouns and jargon
it is better than any spelled-out substitution, because it does not change the
text at all — which means it sidesteps everything in §4 onwards. Nothing in this
repo uses it, and it is the single largest omission in this material.

---

## 3. Normalisation is the highest-value thing a model can do here

Set prosody aside. The thing that makes synthesised speech sound wrong is not
its intonation — it is reading `$1,400` as "dollar one comma four zero zero".

Turning written text into what a person would actually *say* is called text
normalisation, and it is a pure text-to-text transformation on supplied input:
precisely the shape of work a 3B model is good at ([`01` §12](01-foundation-models-stack.md)).

The justification for spending a model on it rather than a lookup table has to
be **context-dependence**, because anything context-free belongs in a table:

| Written | Read as | Why a table fails |
|---|---|---|
| `St. Louis` / `Main St.` | "Saint Louis" / "Main Street" | Same token, opposite expansions |
| `1996` / `1,996` | "nineteen ninety-six" / "one thousand nine hundred ninety-six" | Year vs quantity is contextual |
| `Dr. Okonkwo` / `Elm Dr.` | "Doctor" / "Drive" | Same token |
| `read` (past / present) | /rɛd/ / /riːd/ | Homograph — needs the sentence |
| `IEEE` / `NASA` / `iOS` | "I triple E" / "NASA" / "eye-oh-ess" | Initialism, acronym, and neither |

> **Be honest about the baseline.** `AVSpeechSynthesizer` has its own normaliser
> and it is decent — it already handles most plain numbers and common
> abbreviations. This earns its place on text dense with ambiguity, and on
> ordinary prose it buys very little in exchange for a second of latency before
> the first word. Run it on hard passages, not on everything.

---

## 4. Ask for edits, not for output ⭐

Here is the whole idea, and the part that generalises furthest beyond speech.

**The obvious design fails.** Ask the model to return the rewritten sentence and
you get something correct and unusable:

```
"Dr. Smith paid $1,400 in 1996."
   → "Doctor Smith paid fourteen hundred dollars in nineteen ninety-six."
```

There is no recoverable relationship between those two strings. Diffing them
does not help: `1996` and `nineteen ninety-six` share no anchor, and if the
model also fixed a typo the diff becomes uninterpretable.

**The second obvious design fails worse.** Ask for offsets — `{ start: 15,
end: 21, spoken: "..." }` — and you have asked a 3B model to count characters.
That is arithmetic, the not-fixable-by-prompting row of
[`03` §6](03-prompting-and-schemas.md). An off-by-two does not fail loudly; it
shifts every highlight after it, for the rest of the document.

**So ask for neither.** Ask what changes and how, and let Swift work out where:

```swift
// apps/ios-diction/Diction/Sources/models/spoken-form.swift
@Generable(description: "A single span of text that is read aloud differently from how it is written.")
struct SpokenForm: Codable, Hashable {
    @Guide(description: "The text exactly as it appears in the passage, copied character for character including punctuation. Never a paraphrase, never re-typed from memory.")
    var written: String

    @Guide(description: "How that span should be read out loud, in ordinary words. 'nineteen ninety-six', not '1996'. Expand it fully; do not abbreviate it differently.")
    var spoken: String
}
```

The model contributes linguistic judgement. **Swift searches the user's own text
for each `written` and that is where every position comes from.** The model
never emits a number.

> **The rule to take away.** Whenever a model's answer has to be related back to
> a position in a document, have it identify the target by *content* and locate
> it yourself. This is the same division of labour as `EntrySearchTool` in
> Margin, where the model chooses keywords and Swift does the scoring, and it
> applies to redaction, citation, annotation, linting — anything where a wrong
> offset is a silent corruption rather than a visible error.

Three things fall out of it for free.

**A hallucination filter.** A `written` that does not occur cannot be located,
so it is discarded — mechanically, with no judgement required:

```swift
// apps/ios-diction/Diction/Sources/speech/alignment-builder.swift
        /// Substitutions whose `written` text does not occur in the passage at
        /// all. The model invented them, and dropping them is a free
        /// hallucination filter — mechanically checkable, no judgement needed.
        /// Surfaced rather than swallowed, because a rising count here means the
        /// prompt or the chunking has gone wrong.
        let unmatched: [SpokenForm]
```

**Longest-first resolution**, which is what makes the `St.` case work at all. A
model that returns both `"St. Louis"` → "Saint Louis" and `"St."` → "Street"
must not let the short rule claim the span inside the long one:

```swift
// apps/ios-diction/Diction/Sources/speech/alignment-builder.swift
        let ordered = substitutions
            .enumerated()
            .sorted { ($0.element.written as NSString).length > ($1.element.written as NSString).length }
```

**A bounded blast radius for prompt injection.** Pasted text is arbitrary. Even
a fully successful injection can only produce a bad `SpokenForm`, and one whose
`written` is not in the passage never survives to affect anything.

---

## 5. The alignment map

Once the text is rewritten there are two strings: the one the user sees and the
one the synthesiser reads. Every mark indexes the second; every highlight must
index the first.

```swift
// apps/ios-diction/Diction/Sources/speech/alignment.swift
struct AlignmentSpan: Equatable {
    let spoken: Range<Int>
    let original: Range<Int>
    /// True when this span is text the model replaced. Unchanged runs map
    /// character-for-character; substitutions map whole-to-whole.
    let isSubstitution: Bool
}
```

Unchanged runs map exactly. A substitution maps whole-to-whole, so a mark
landing on "hundred" while the voice reads "fourteen hundred dollars"
highlights `$1,400` entire. That is correct rather than a compromise — there is
no sub-token correspondence to be had, and highlighting a fraction of `$1,400`
would be a lie about which part is being read.

```swift
// apps/ios-diction/Diction/Sources/speech/alignment.swift
        for span in spans where span.spoken.overlaps(probe) {
            let mapped: Range<Int>
            if span.isSubstitution {
                mapped = span.original
            } else {
                let delta = span.original.lowerBound - span.spoken.lowerBound
                let low = max(probe.lowerBound, span.spoken.lowerBound) + delta
                let high = min(probe.upperBound, span.spoken.upperBound) + delta
                mapped = low..<max(low, high)
            }
```

**Offsets are UTF-16** throughout, because that is what
`willSpeakRangeOfSpeechString` hands you and what `NSString` indexes. Using
`String.Index` means converting on every callback, several times a second, for
no benefit — and it is how emoji quietly break your highlighting.

**The translation happens in exactly one place**, and everything above it is
written as though the rewrite never occurred:

```swift
// apps/ios-diction/Diction/Sources/speech/speaker.swift
    private func handleWillSpeak(_ spokenRange: NSRange) {
        guard let alignment else { return }
        highlighted = alignment.originalNSRange(forSpoken: spokenRange)
    }
```

> **The design payoff.** `Alignment.identity(for:)` gives a map where every
> offset is itself, so "speak it as written" and "speak it as directed" are the
> same method with a different argument. No branch anywhere in the playback path
> asks whether normalisation has happened. When you build an A/B, make the two
> sides one code path or you are comparing your plumbing, not your feature.

---

## 6. Chunking that cannot corrupt

A passage over ~1,200 characters will not fit alongside instructions and output
in 4,096 tokens. Split on sentence boundaries — not a fixed cut, because context
is the only thing that disambiguates `St. Louis`, and `NLTokenizer` also knows
that the full stop in `St.` is not a sentence end.

The important part is what happens after:

```swift
// apps/ios-diction/Diction/Sources/intelligence/normaliser.swift
        let deduped = Self.dedupe(proposed)
        let result = AlignmentBuilder.build(original: text, substitutions: deduped)
        return (result.applied, result.unmatched.count)
```

Substitutions are resolved against the **whole** passage, never chunk by chunk.
Because no offset was ever produced by the model, no offset ever crossed a chunk
boundary — so **a chunking bug costs a missed expansion and can never cause a
wrong highlight.** That property is a consequence of §4, and it is the kind of
thing worth noticing when you choose a schema: some designs make whole classes
of bug unrepresentable.

> **Gotcha.** The same design has one real limitation. Substitutions are matched
> by text, so one written form gets one reading across the passage — a document
> using `St.` as both "Saint" and "Street" cannot be served by two entries both
> saying `written: "St."`. The mitigation is in the instructions (widen the
> written form when a token reads two ways) plus longest-first resolution. It is
> a mitigation, not a fix, and the alternative is model-supplied offsets, which
> is worse in a way much harder to notice.

---

## 7. Instructions for this job

Short, concrete, and explicit about the licence to return nothing:

```swift
// apps/ios-diction/Diction/Sources/intelligence/session-factory.swift
        """
        Context decides the reading. "St." is "Saint" in "St. Louis" and "Street" \
        in "Main St."; 1996 is "nineteen ninety-six" as a year and "one thousand \
        nine hundred ninety-six" as a quantity. When the same abbreviation is read \
        two ways in one passage, include enough surrounding words in the written \
        form to tell the two apart.
        """
```

Two details that matter more than they look:

- **"Copy character for character."** The written form is searched for
  literally, so a helpfully-retyped approximation is silently discarded. Say so
  in the instructions *and* in the `@Guide`.
- **"If nothing would be read differently, return an empty list."** Without it
  the model treats the array as something to fill and starts returning
  `written: "quickly", spoken: "quickly"`. Pair it with `.maximumCount(12)` on
  the array — see [`03` §5](03-prompting-and-schemas.md).

Sampling is greedy, and it matters more here than in most apps: a passage that
reads "nineteen ninety-six" on Monday and "one thousand nine hundred ninety-six"
on Tuesday reads as a bug, even though both are defensible.

---

## 8. Testing this without asserting on taste

You cannot assert that a reading is good. You can assert nearly everything else,
and the offset arithmetic is both the most bug-prone part and completely
deterministic — so it is testable in the ordinary way, with no model in the
loop:

- Every `written` in the applied list occurs verbatim in the passage.
- Mapping the full spoken range returns the full original range.
- A mark inside a substitution returns that substitution's whole original span.
- Substitutions at index 0 and at the very end map correctly — off-by-one lives
  at the edges.
- Text after a substitution of a *different length* still maps exactly. This is
  the test that catches the bug you will actually write.
- Emoji and combining characters do not shift anything, which is what UTF-16
  offsets are for.
- A deletion (`spoken: ""`) does not corrupt the offsets that follow it.

Diction's harness runs 33 of these and was executed on the machine this was
written on. The model half could not be; the arithmetic half did not need to be.

---

## 9. What is not built

| Not built | Would need | Why it is out |
|---|---|---|
| **IPA pronunciation** | `AVSpeechSynthesisIPANotationAttribute` on an attributed string | **The sharpest gap.** Better than substitution for names and jargon, and it changes no text, so §§4–6 do not apply at all |
| Per-segment prosody | The four utterance properties from §2, driven by a `@Generable` plan | The obvious next step; attaches at the same seam |
| Voice casting for dialogue | One utterance per speaker, plus a queue | Needs speaker attribution, a separate problem |
| Live rate change | Pre-render + `AVAudioUnitTimePitch`, as Aloud does | A whole pipeline, disproportionate for a workbench |
| SSML | — | Rejected: ranges index the markup, and prosody properties are ignored |

---

## Next

[`apps/ios-diction/ARCHITECTURE.md`](../../apps/ios-diction/ARCHITECTURE.md) has
the full argument, including §6 — a measurement of what porting Margin's
`intelligence/` layer to a second product actually cost, which turned out to
contradict Margin's own claim about it.
