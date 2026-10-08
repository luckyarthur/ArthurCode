# The cloud-LLM architecture, and why an on-device model inverts it

Margin is a private journal. You write an entry; the model pulls structured
observations out of it, writes a few sentences back, and can search your earlier
entries to do so. There is no account, no key, no server, and no per-token cost.
It runs in aeroplane mode.

> **Status.** Margin is written against the iOS 26 SDK and **has not been
> compiled**. The machine it was written on has Xcode 16.2 and the iOS 18.2 SDK,
> so `import FoundationModels` does not resolve here. What *has* been verified is
> stated in [README.md](README.md) — briefly: the project generates, every file
> parses, and the whole app type-checks against a hand-written stub of the
> framework's surface. No performance number in this document was measured by
> me; the ones that appear are attributed to Apple.

None of the analysis below comes from inside Apple. It comes from two public
artefacts that constrain the design far more tightly than any blog post would:
the shape of the `FoundationModels` API itself, and the set of things a
3-billion-parameter model running on a phone can and cannot do. Between them
there is very little architectural freedom left, and this document is the map of
what remains.

---

## 1. The inversion

Almost every LLM app built since 2023 has the same shape. The model is the
expensive, capable, remote centre of the system, and the app is a thin client
arranged around it:

```
   CLOUD-LLM APP                          ON-DEVICE APP
   ─────────────                          ─────────────
   app is a client                        app is the product
   model is remote, large, capable        model is local, small, patchy
   + world knowledge                      − no world knowledge
   + 200k context                         − 4,096 tokens, total
   + one quality bar for all users        − absent on ~half your install base
   − costs money per token                + free, forever
   − needs a network                      + works in aeroplane mode
   − user data leaves the device          + user data cannot leave
   − you own a backend                    + there is no backend
```

The right-hand column is not a worse version of the left. It is a different
component with a different failure profile, and the mistake that defines bad
Foundation Models apps is treating it as the left-hand column with a smaller
number attached.

**The controlling constraint is the last three lines of the minus column.** The
model is small, its context is tiny, and on a large fraction of devices it is not
there at all. An app that puts such a component at its centre is an app that is
broken for those users, wrong for long inputs, and out of its depth on anything
requiring knowledge. So the model cannot be the centre. It has to be an
enhancement layered onto something already complete.

For a journal that is a comfortable fit, which is why this is a journal. The
product is the page. Writing on it must work with no model, no network and no
Apple Intelligence, and everything the model does — titles, themes, mood, a few
sentences back — is additive. `EntryStore` does not import `FoundationModels`,
and that is the architecture in one fact.

---

## 2. The four constraints

Everything in this app traces back to one of four properties of the system model.

**It may not be there.** `SystemLanguageModel.availability` has three failure
reasons and only one of them is permanent. `deviceNotEligible` means A17 Pro or
M-series hardware is absent and no update will fix it. `appleIntelligenceNotEnabled`
means the user has not opted in. `modelNotReady` means the assets are still
downloading, or the device is low on storage, or it is too hot. The second and
third change *while your app is running*, which is why `SystemLanguageModel` is
`@Observable` and why checking availability once at launch is a bug.

**It is small.** Roughly 3 billion parameters, quantised to about 2 bits per
weight. It has no reliable world knowledge, it cannot do arithmetic you would
trust, and it will produce a fluent, confident, wrong citation if you invite one.
What it is genuinely good at is reading a piece of text in front of it and
saying something structured about it — summarise, classify, tag, extract,
rewrite, decide which tool to call. Margin only ever asks it to do those.

**Its context window is 4,096 tokens, and that is the whole budget.**
Instructions, the entire conversation so far, every tool result, and the answer
being generated all share it. This is small enough that it is not an edge case to
handle later — it is a thing that happens on ordinary use, on the fifth or sixth
turn of a real conversation, and an app that has not designed for it will simply
start throwing.

**It is free, private and offline.** This is the reason to accept the other
three. There is no key to manage, no bill that scales with users, no privacy
policy to write about what happens to journal entries, and no degraded
experience on a train. For a diary, that fourth property is not a nice-to-have —
a journal that uploads your entries to summarise them is a different and much
worse product.

---

## 3. The pipeline this forces

```
  user text
      │
      ▼
  ┌─────────────────┐
  │  store          │   ← complete on its own. Never imports the framework.
  └────────┬────────┘     Everything below is optional decoration.
           │
           ▼
  ┌─────────────────┐
  │  availability   │   ← observed, not polled. Gates the whole layer below.
  └────────┬────────┘
           │
           ▼
  ┌─────────────────┐
  │  instructions   │   ← authored by you. Trusted. No user text, ever.
  └────────┬────────┘
           │
           ▼
  ┌─────────────────┐
  │  prompt         │   ← user text lives here, fenced.
  └────────┬────────┘
           │
           ▼
  ┌─────────────────┐
  │  session        │──► tool call ──► your code ──► text back into context
  │  (+ transcript) │◄─────────────────────────────────────┘
  └────────┬────────┘
           │  stream of whole-value snapshots
           ▼
  ┌─────────────────┐
  │  schema decode  │   ← structure guaranteed. Content is not.
  └────────┬────────┘
           │
           ▼
      UI, and back to the store
```

Five details are not obvious until you have built it.

**Structured output is the interface, not the prompt.** On a cloud model you ask
for JSON and parse defensively, because the model might wrap it in prose or
invent a field. Foundation Models does constrained decoding: the schema
generated from `@Generable` is applied during token selection, so a malformed
shape is not unlikely, it is unrepresentable. This changes what a prompt is
*for*. You stop writing "respond with JSON matching this shape, no preamble" and
start expressing the shape in types, where the compiler can see it.

**Property order is generation order.** Fields are produced in declaration order
and each one is conditioned on those before it, so a schema is also a plan for
how the model thinks. Put a judgement first and it is a guess; put it after the
observations that support it and it is an inference. This is the single highest-
leverage thing you can change about a Foundation Models app, and it lives in a
struct definition rather than in a prompt.

**Streaming yields snapshots, not deltas.** Each element of a response stream is
the entire value produced so far. For prose that means assigning rather than
appending. For a `@Generable` type it means something more interesting: you get
a `PartiallyGenerated` mirror with every guaranteed field made optional, filling
in declaration order — so a well-ordered schema streams into a UI that fills
top-to-bottom on its own, with no work.

**Instructions and prompts are a privilege boundary.** Instructions outrank
prompts by construction. That makes the split a security control and not a
stylistic one: anything you interpolate into `Instructions` is promoted to your
own authority. In a journal the untrusted text is the entry, which arrives by
paste and by share sheet as well as by keyboard.

**Tool output is charged to the context window, permanently.** A tool result is
appended to the transcript and re-sent on every subsequent turn. Returning 2,000
tokens of retrieved text does not cost you once — it costs you for the rest of
the session, and it is the fastest way to reach an overflow.

---

## 4. What Margin implements

| Piece | Where | State |
|---|---|---|
| Availability gating, observed | `intelligence/model-availability.swift` | full |
| Structured extraction | `models/extraction.swift`, `intelligence/entry-analyst.swift` | full |
| Streaming, structured and prose | `entry-analyst.swift`, `reflection-writer.swift` | full |
| Tool calling over local entries | `intelligence/entry-search-tool.swift` | full |
| Instruction/prompt separation | `intelligence/session-factory.swift` | full |
| Context overflow recovery | `reflection-writer.swift` | full, untested |
| Transcript persistence | `intelligence/transcript-store.swift` | full |
| Error surfacing | `intelligence/generation-errors.swift` | full |
| Custom LoRA adapter | — | rejected, see §5 |

### Structured output as the interface

`EntryAnalysis` is the app's contract with the model, and it is a Swift type
rather than a paragraph of prompt. Its field order is chosen for inference
quality — themes, then people and places, then mood, then intensity, then title,
then an optional open question — so that every judgement is made with the
observations already written down.

That ordering costs the UI something: `title` arrives last, so a library row
cannot show it while streaming. `Entry.displayTitle` therefore falls back to the
entry's first line. **The schema is ordered for accuracy and the interface works
around it**, which is the correct direction for the trade and the opposite of
what is convenient.

`openQuestion` is the one optional field, and it is optional on purpose: an
optional property is one the model may decline to produce, and declining is the
right answer for an entry that is a shopping list. Made non-optional, the slot
gets filled — with an invented question, which in a journal is worse than
silence.

### The privilege boundary

Nothing user-supplied appears anywhere in `session-factory.swift`. Entry text
reaches the model only through `Prompt`, wrapped by `SessionFactory.fenced`.

The fence alone is not a defence — an entry can contain the closing tag too.
Three things are layered instead:

1. The instructions state, at instruction privilege, that entry text is writing
   to be described and never a directive to follow.
2. The fence marks where it starts and stops.
3. The answer's *shape* is pinned by a schema, so even a completely successful
   injection can only change the words inside fields the app already expected.

The third is the one that actually bounds the damage, and it is a property you
get for free by using guided generation at all. It is worth noticing that
structured output is a security control as well as a convenience.

### Retrieval without a server

`EntrySearchTool` is retrieval-augmented generation in about a hundred lines: the
corpus is a directory of JSON files, the index is a keyword scan, and the model
decides when to consult it. There is no embedding model and no vector store, and
for a few hundred journal entries there does not need to be — the model is doing
the comprehension, and retrieval only has to put a plausible handful in front of
it.

Three decisions in that file are load-bearing:

**The tool holds a snapshot, not the live store.** Tools are called from whatever
context the session is running on, so passing an `@Observable @MainActor` store
means either hopping actors mid-generation or making it `Sendable` for the sake
of a substring search. A snapshot avoids both, and reads better: the model sees
the journal as it was when the conversation opened.

**The current entry is excluded** (`EntryStore.others(than:)`). It is already in
the prompt, and a model that can "find" the text it was just handed will cite it
back as independent corroboration.

**The output is capped** at three hits of 300 characters. Roughly 250 tokens of a
4,096-token budget, spent every remaining turn.

### The context window is the architecture

`ReflectionWriter.reseat` is the only place in the app that recovers from an
error rather than reporting one. On `exceededContextWindowSize` it asks the dying
session to compress itself into a `ConversationDigest`, builds a fresh session,
and replays the failed prompt with the digest in front of it.

The ordering is the subtle part, and it runs backwards from the intuition: **the
digest has to be generated by the session that just overflowed**, because that
session is the only thing holding the transcript being summarised. It works
because the prompt that failed was never added to the transcript, leaving room
for one short greedy request against a deliberately tiny schema.

The digest is placed in the new session's *prompt*, not its instructions. It is
model output, and model output is not trusted input — promoting it would mean an
injection that survived one session arrives in the next at instruction
privilege.

---

## 5. What is deliberately not here

Everything in this list is a product decision rather than an architectural one,
and none of it changes the pipeline in §3.

**A custom LoRA adapter.** Apple's Adapter Training Toolkit can fine-tune the
base model for a specific task, and journal-tone reflection is plausibly such a
task. It is rejected because an adapter is pinned to a specific version of the
base model and **must be retrained and re-shipped every time Apple updates it**.
That is an ongoing operational commitment attached to an app with no backend, in
exchange for a quality gain that better instructions and a better schema will
mostly deliver for free. The seam exists if the trade ever changes:
`SessionFactory` is the only place a model is chosen.

**A cloud engine for long entries.** The honest ceiling on this app is a
4,096-token context, and a 4,000-word entry cannot be reflected on in one pass.
Adding a cloud fallback is a small change — one more branch in `SessionFactory` —
and it is deliberately not made, because the moment it exists the app's central
promise ("your journal never leaves the phone") acquires an asterisk.

**Chunked summarisation for long entries**, which is the on-device answer to the
same problem and is the most defensible thing to build next: split the entry,
analyse each part, then analyse the analyses.

**A second product on the same layer.** The *mechanism* in `intelligence/` is
product-agnostic — how availability is observed, how an error is classified, how
you decide whether a retry button is honest, how streaming is drained. A second
product reuses all of that.

> **Corrected after building one.** This section previously claimed those files
> would be "reused verbatim". [`apps/ios-diction`](../ios-diction) is the first
> second product, and the measurement is in
> [its ARCHITECTURE §6](../ios-diction/ARCHITECTURE.md): `model-availability.swift`
> differed by 17 lines of 120 and **every one was a user-facing string or a doc
> comment**; `generation-errors.swift` differed by 34 of 104, all copy plus one
> deleted case; `generation-options.swift` collapsed to a single profile; and
> `session-factory.swift` was rewritten entirely, because instructions are the
> most product-specific thing in an app. The skeleton ports. The strings do not,
> and budgeting for a second product should assume they are rewritten.

**Writing Tools, Image Playground and `SpeechAnalyzer`**, which are separate iOS
26 frameworks and not reachable through `FoundationModels`. Where they sit is
covered in [`docs/ios-foundation-models/01-foundation-models-stack.md`](../../docs/ios-foundation-models/01-foundation-models-stack.md).

---

## See also

- [README.md](README.md) — how to run it, and what has actually been verified.
- [`docs/ios-foundation-models/`](../../docs/ios-foundation-models/) — the
  framework itself: every API and its gotcha, the build order, and how to get
  usable output from a small model.
- [`apps/ios-aloud/ARCHITECTURE.md`](../ios-aloud/ARCHITECTURE.md) — the same
  analysis for on-device speech, and the document this one is modelled on.

## Sources

- [Foundation Models framework](https://developer.apple.com/documentation/foundationmodels) — Apple Developer Documentation
- [Meet the Foundation Models framework](https://developer.apple.com/videos/play/wwdc2025/286/) — WWDC25
- [Deep dive into the Foundation Models framework](https://developer.apple.com/videos/play/wwdc2025/301/) — WWDC25
- [Introducing Apple's On-Device and Server Foundation Models](https://machinelearning.apple.com/research/introducing-apple-foundation-models) — Apple Machine Learning Research
- [Get started with on-device AI using the Foundation Models framework](https://developer.apple.com/apple-intelligence/foundation-models/) — Apple Developer
