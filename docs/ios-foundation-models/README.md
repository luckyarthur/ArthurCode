# Apple's on-device LLM: the Foundation Models framework

How to use the ~3B model that ships inside iOS 26 — free, offline, private, and
absent on a large share of devices. Written for an iOS engineer who wants to put
it in a real app rather than a demo.

| doc | role |
|---|---|
| [`01-foundation-models-stack.md`](01-foundation-models-stack.md) | Every API, what it is actually for, and the gotcha in each. **Reference; dip in and out.** |
| [`02-build-step-by-step.md`](02-build-step-by-step.md) | Fourteen steps in build order, each priced by what skipping it costs. **Read top to bottom.** |
| [`03-prompting-and-schemas.md`](03-prompting-and-schemas.md) | How to get good output from a small model. **Read when the output is bad.** |
| [`04-directing-speech.md`](04-directing-speech.md) | Foundation Models and text-to-speech — what the model can and cannot do to a voice. **Read if you thought this framework could speak.** |

Start with 02 if you want to build. Start with 01 if you want to understand the
platform. Come back to 03 when the code is right and the answers are not. 04 is
a worked case study and stands on its own.

## The one idea

**The schema is the prompt.**

Everything else follows from it. Guided generation applies a schema during token
selection, not after, so a `@Generable` return type is not a convenience over
parsing JSON — it is the mechanism by which a small model becomes usable at all.
The shape you declare determines what the model can say, the *order* you declare
it in determines the order it reasons in, and a rule expressed as a type is one
the model cannot break rather than one it might follow.

Which means the highest-leverage edit in a Foundation Models app is almost never
in a prompt. It is in a struct.

The second idea, which is a product decision rather than a technical one: **the
model is an enhancement, never a foundation.** It is small, its context is 4,096
tokens, and on a large share of devices it is not there. Whatever you build has
to be complete without it.

## Working code

Two apps. Docs 01–03 quote the first; doc 04 quotes the second.

[`apps/ios-margin`](../../apps/ios-margin) — a private journal that extracts
structured observations from an entry, streams a reflection back, and searches
your earlier entries to write it.

- [`ARCHITECTURE.md`](../../apps/ios-margin/ARCHITECTURE.md) — why an on-device
  model inverts the architecture every cloud-LLM app uses.
- [`README.md`](../../apps/ios-margin/README.md) — how to run it, and precisely
  what has been verified.

[`apps/ios-diction`](../../apps/ios-diction) — a workbench that works out how a
passage should be *read aloud*, then speaks it two ways so you can hear the
difference.

- [`ARCHITECTURE.md`](../../apps/ios-diction/ARCHITECTURE.md) — the two-string
  problem, and §6's measurement of what reusing Margin's layer actually cost.
- [`README.md`](../../apps/ios-diction/README.md) — how to run it, and which of
  three verification tiers each file reached.

> **Read those READMEs before trusting any of this.** Unlike
> [`docs/ios-speech/`](../ios-speech/), whose contents were probed on a running
> simulator, **nothing here has been compiled against the real
> `FoundationModels`.** The machine it was written on has Xcode 16.2 and the iOS
> 18.2 SDK; the framework needs Xcode 26.
>
> What *was* verified differs by file, and the two READMEs say which. Both
> projects generate, every source parses, and both apps type-check — Margin
> entirely against a hand-written stub of the framework's surface, Diction
> against Apple's real AVFoundation headers for everything outside
> `intelligence/`. Diction's alignment maths went further still and was
> **executed**, against 33 assertions. So the apps are internally consistent;
> the stub remains an assumption about Apple's API rather than a copy of it.
> Four likely drift points are flagged **⚠ Verify** in `01`. Every performance
> figure is Apple's, attributed.

## Things that are not what the documentation implies

Each of these is reasoned from the shape of the API rather than found by
probing — and each would cost a day.

- **A response stream yields snapshots, not deltas.** Every element is the whole
  answer so far. `text += partial.content` compiles, runs, and prints the opening
  words dozens of times. It looks like a model failure and is a loop failure.
- **Availability is not a device capability.** It changes while your app is
  running — the user enables Apple Intelligence, the assets finish downloading.
  Checking it once at launch is a bug, and `SystemLanguageModel` is `@Observable`
  precisely because of it.
- **Property order changes answer quality.** Fields generate in declaration
  order, conditioned on what came before, so declaring a judgement before the
  evidence makes it a guess. Nothing in the API's shape suggests that reordering
  a struct is a quality lever, and it is the largest one available.
- **The 4,096-token window is everything at once** — instructions, the whole
  transcript, every tool result, and the answer being written. And a tool result
  is re-sent on every subsequent turn, so an oversized one is not a cost you pay
  once.
- **A tool that throws kills the turn.** Returning the sentence "no results were
  found" lets the model recover; throwing gives the user nothing. The protocol
  being `throws` reads as an invitation to use it.
- **Guardrails fire on ordinary content**, on input and output both. Whatever
  your app is, some genuine user text will trip them, and the copy for that case
  needs writing before you need it.

## Related

- [`docs/ios-speech/`](../ios-speech/) — the on-device speech stack, and the
  documents these are modelled on. `SpeechAnalyzer` and Foundation Models are
  separate frameworks that pair naturally: transcribe, then structure.
