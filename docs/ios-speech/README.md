# Text-to-speech on iOS: how a Speechify-class reader works

Two documents on building an app that reads any text aloud while highlighting each word
as it is spoken — the Speechify experience — entirely on-device.

| | |
|---|---|
| **[01 — The iOS speech stack](01-ios-speech-stack.md)** | Every API you need, what it is actually for, and the gotcha in each. Reference; dip in and out. |
| **[02 — Building it, step by step](02-build-step-by-step.md)** | Thirteen steps in build order. Each says what to build, which technology and why, the code, how to verify, and the cost of skipping. Read top to bottom. |

Start with 02 if you want to build; start with 01 if you want to understand the platform.

## The one idea

Playing synthesised speech takes four lines. Knowing **which word is being spoken at the
fourteen-second mark** is the problem, and every hard decision follows from it.

The answer is a table of **speech marks** — every word, its position in the *text*, and
its position in the *audio*. Once that exists, highlighting is a lookup by time,
tap-to-seek is a lookup the other way, scrubbing is free, and reading speed becomes a
playback setting rather than a reason to re-synthesise.

Speechify gets that table from its API. On-device you make it yourself, from
`AVSpeechSynthesisMarker`. Same data structure, same reader code downstream.

## Working code

`apps/ios-aloud` is a complete implementation — import (paste, web, PDF, OCR), render,
speech marks, word highlighting, scrubbing, tap-to-seek, 0.5×–4.5×, Personal Voice,
background audio. No network, no account, no API key.

- **[README](../../apps/ios-aloud/README.md)** — how to run it
- **[ARCHITECTURE](../../apps/ios-aloud/ARCHITECTURE.md)** — Speechify's architecture, derived from its public API contract and iOS's constraints, and which parts Aloud implements

Every code sample in these documents is from that app or from a probe that was run
against a simulator. Where something is unverified, it says so.

## Things that are not what the documentation implies

Each was found by probing, and each would have cost a day:

- **`write(_:toBufferCallback:toMarkerCallback:)` never fires its marker callback** for
  Apple's built-in voices. Markers arrive through the delegate instead — including
  during `write`.
- **Personal Voice cannot be written to a file.** `write` refuses it and speaks aloud
  instead, so awaiting buffers hangs.
- **`AVAudioPlayer.rate` caps at 2×**, which disqualifies it for this class of app.
- **Only `.word` markers are emitted**, never `.sentence`, despite the enum.
- **`byteSampleOffset` restarts at zero on every `write` call.**

## Related

- **[docs/ios-foundation-models/04 — Directing speech with the model](../ios-foundation-models/04-directing-speech.md)** —
  what an on-device LLM can and cannot contribute to speech. It cannot synthesise
  anything; what it can do is work out how text should be *read*, which creates a
  second string and the problem of mapping marks back to the first. That document
  extends §2's rejection of SSML here into the case where you rewrite the text
  yourself.
