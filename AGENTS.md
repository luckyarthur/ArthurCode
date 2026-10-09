# AGENTS.md

Instructions for AI agents working in this repo. `CLAUDE.md` is a symlink → `AGENTS.md`; edit only this file.

## Runtime & tooling

- Bun for everything: runtime, package manager, scripts. Never invoke `node` / `npm` / `npx` / `yarn` — use `bun` / `bunx` / `bun add` / `bun run`.
- Bun runs `.ts` / `.tsx` source directly. No build step. Workspace packages set `main` to the source `.ts` file.
- Workspace linker is `isolated` (`bunfig.toml`). Each workspace has its own `node_modules`.
- Workspace dependency syntax: `"@arthurcode/<name>": "workspace:*"`.
- Reference material for OpenTUI, Hono, and Bun is installed under `.claude/skills/`. **Read these first** for any question about those libraries — they're curated and give cleaner context than grepping `node_modules` or web search. Fall back to `node_modules/<pkg>/**/*.d.ts` only when the skill doesn't cover the question. Known exception: the OpenTUI skill is out of date for `<textarea>` — see below.

## Repo layout

- `apps/*` — deployable end-products (server, cli, …). New deployables go here.
- `packages/*` — shared libraries imported by apps. New shared code goes here.
- Workspaces glob is `["apps/*", "packages/*"]`; new directories are picked up on the next `bun install`.

## TypeScript

- `tsconfig.base.json` at the root is the single source of truth for shared compiler options. Don't duplicate base options into per-package tsconfigs.
- Each package has its own `tsconfig.json` that extends `../../tsconfig.base.json`. Per-package overrides (e.g. `jsx` / `jsxImportSource` for React apps) belong here, not in the base.
- Root `tsconfig.json` has empty `include` / `files` — it does not type-check anything itself. Use `bun run check` to type-check every package via separate `tsc -p` invocations.
- Don't use project references (`composite: true` forces declaration emit that Bun doesn't need).

## File naming

- File names: **kebab-case** (`ascii-art.tsx`, `prompt-area.tsx`, `home.tsx`).
- Exported component identifiers: **PascalCase** (`AsciiArt`, `PromptArea`, `Home`).
- Filename and identifier case are independent — kebab filenames do not change the exported symbol's case.

## CLI app structure (`apps/cli/src/`)

- `index.tsx` is entry-only: bootstrap the renderer and render `<RouterProvider />`, nothing else. **Every provider lives in `RootLayout`** (`layouts/root-layout.tsx`), the layout route — theme → toast → keyboard layers → chat config → dialogs → `ThemedRoot` (paints the background) → `<Outlet />`. It never unmounts, so all of them persist across navigation.
- `router.tsx` — route table. Single source of truth; register new routes here.
- `screens/` — top-level views (one per route).
- `layouts/` — persistent shells that wrap a group of routes via `<Outlet />` (React Router pattern).
- `components/` — reusable components.
- No `.tsx` files loose at the `src/` root other than `index.tsx` and `router.tsx` (router is configuration, not a component — that's the documented exception). Everything else nests under `screens/`, `layouts/`, or `components/`.

## Routing

- React Router v7 with `createMemoryRouter` (no URL bar — appropriate for terminal context).
- Routes nest under `RootLayout`: `/` (Home), `/sessions/new`, and `/sessions/:id` (Chat).
- **`/sessions/new` is an optimistic landing pad.** Home navigates there instantly with `{ message }` in router state; it shows the message and a spinner in the same `SessionShell` the session uses, runs `POST /sessions` in the background, then `navigate(…, { replace: true })`s to `/sessions/:id`, handing the message on so Chat sends it as the first turn. Reached without state, it replaces itself with `/`. On failure it shows an `ErrorMessage` and re-enables the input; sending again retries. Don't move session creation back onto Home — that's the multi-second freeze this screen exists to hide.
- Both session screens render inside `components/session-shell.tsx` (sticky-bottom transcript, input, spinner/hint footer), with the transcript built from `components/messages/` (`UserMessage`, `BotMessage`, `ErrorMessage`). `BotMessage` names the model from the message's `metadata.modelId`, which the server stamps on each reply.
- **A session belongs to the directory it started in.** `POST /sessions` records the CLI's launch directory as `Session.cwd` (`LAUNCH_DIR` in `lib/session-directory.ts`), and the agent's tools only ever run in the launch directory (`ROOT` in `packages/ai/src/tools/workspace.ts`). So a session reopened from another directory opens **read-only**: its history shows, an `ErrorMessage` names the directory it belongs to, a message is refused with a toast rather than sent, and commands still run, so `/new` and `/sessions` lead out. **Blocking is deliberate; don't downgrade it to a warning.** The history's paths and file contents describe the other project, so carrying on would aim its edits and `bash` at the wrong repo, and the fix is just launching `arthurcode` there. The guard lives in Chat, against the `cwd` that `GET /sessions/:id/messages` returns, so it holds however `/sessions/:id` is reached. Directories compare by realpath, so symlinks match. A `cwd` of `null` (sessions created before the column existed) is *unknown*: no project shown, never blocked. `/sessions` lists this directory's sessions first, shows each one's project name, and dims the ones from elsewhere.
- To add a screen: create `screens/<name>.tsx`, register it in `router.tsx`, done.
- Navigate **programmatically** from inside a screen with `useNavigate` from `react-router`. Do NOT bake global keyboard shortcuts into the layout — they conflict with focused inputs (e.g., `<textarea>` swallows numeric keystrokes).

## Dialogs (`components/dialog.tsx`)

- `DialogProvider` (owns *which* dialog is open, by id) / `DialogOverlay` (full-screen backdrop + modal Escape/Ctrl+C) / `Dialog` (titled panel + escape button). `SearchDialog` is the reusable search-bar-plus-scrollable-options variant.
- **The API is state-wise, not component-wise.** A caller opens a dialog by *id* — `useDialog().open("sessions")`, `ctx.dialog.open("theme")` — never by handing a component to `open`. The provider keeps a single `active` id and renders the one matching entry from its `dialogs` registry, so at most one dialog is ever open (opening one replaces whatever was showing). **Add a dialog in two steps:** extend the `DialogId` union in `dialog.tsx`, then add its `id → element` entry to the `DIALOGS` registry in `layouts/root-layout.tsx` — the `Record<DialogId, ReactNode>` type forces the second step. A command then opens it by that id.
- **Dialogs use app hooks directly.** The registry is rendered by `DialogProvider`, which sits inside the full provider tree (router → root-layout's theme → toast → layers → chat config), so a dialog may call `useTheme`, `useThemeControls`, `useNavigate`, `useRenderer` itself — e.g. `ThemeDialog` reads `useThemeControls()`. Nothing is threaded through `open`; the registry lives at the composition root precisely so `dialog.tsx` and the opening commands stay decoupled from concrete dialogs.
- A dialog that reads typed input (e.g. `SearchDialog`'s search bar) keeps the live value in a **ref**, not React state: OpenTUI registers a `useKeyboard` handler once, so accumulating into state reads a stale closure and drops keystrokes (same reason the chat prompt lets the `<textarea>` own its text). Bump a reducer to repaint.

## Hono server (`apps/server/`)

Mirrors the CLI's entry/route-table split. Source under `src/`:

- `index.ts` — entry only: wire `app` into the Bun adapter (`export default { port, fetch: app.fetch }`) and re-export `AppType`. No routing logic here.
- `app.ts` — route table. Single source of truth; chain a `.route('/<name>', <group>)` for each route group, then `export type AppType = typeof app`. Keep the calls chained so the full route type flows into `AppType` for typed RPC clients. App-level middleware (e.g. `logger()`) lives here.
- `routes/<group>/` — one folder per endpoint / route group, mounted under its base path in `app.ts`:
  - `index.ts` — the route group as its own `new Hono()` sub-app. Paths are **relative to the mount point** (`.get('/')` on a group mounted at `/health` is `GET /health`). Chain handlers off the `new Hono()` so the exported type carries RPC inference.
  - `schema.ts` — Zod schema(s) for request validation. Add this file **only when the group has input to validate**.
- Examples to copy: `routes/sessions/` is the full reference (POST + `zValidator` + streaming + `schema.ts`); `routes/health/` is the minimal one (plain GET, no schema). Add an endpoint by copying one and registering it in `app.ts`.
- **Every failure is `{ error: string }` JSON** — `app.onError` in `app.ts` maps a thrown `HTTPException` to its status + message and anything else to a logged, generic 500; `.notFound` does the same for unknown paths. The CLI reads that one field with `getErrorMessage` (`apps/cli/src/lib/http-errors.ts`). To fail a request, `throw new HTTPException(status, { message })` rather than hand-rolling a body.
- **`idleTimeout: 255` in `index.ts` is load-bearing.** Bun's default (10s) closes a connection that's silent that long, which cuts a streamed chat turn while the model is thinking. Don't remove it.
- **Database access goes through `@arthurcode/database/client`** (the `prisma` singleton, which throws without `DATABASE_URL`). The package root exports only generated types and enums, so importing a type never needs a database. A schema change needs `bun run db:generate`, then `bun run db:push` against each database (local and deployed).

## iOS apps

All five are standalone SwiftUI apps that share nothing with the TS workspaces, so they are invisible to `bun install` and `bun run check`. Each generates its Xcode project from `project.yml` with XcodeGen, and each uses kebab-case Swift file names with PascalCase types inside — one app per directory under `apps/`. Three target iOS 17; **Margin and Diction target iOS 26**, because Foundation Models has no back-deployment.

### Sing (`apps/ios`)

- **Sing** — a karaoke app. No backend, no network: songs ship in the bundle, takes are saved on-device.
- `cd apps/ios && xcodegen generate` produces `Sing.xcodeproj` (gitignored, like `apps/ios/build/`). Add a target setting or an Info.plist key in `project.yml`; new source files are picked up automatically by the synchronised `Sing` folder. Sources split `models/`, `audio/`, `views/`; `sing-app.swift` is entry-only.
- **Songs are generated assets.** `scripts/karaoke_assets.py` renders the backing tracks *and* emits `songs.json` with word-level lyric timings from the same score, so audio and highlighted lyrics can't drift. Add a song by extending `SONGS` in that script and re-running it — the app needs no change. `scripts/app_icon.py` redraws the icon. Never add commercial recordings to `Resources/`.
- Details — audio session categories, the `deviceCurrentTime` trick that keeps a recorded vocal in sync with the backing track, and the takes store layout — are in `apps/ios/README.md`.

### Conduit (`apps/ios-conduit`)

- **Conduit** — a rule-based proxy client, built to the architecture `NetworkExtension` forces on this class of app. `apps/ios-conduit/ARCHITECTURE.md` is the analysis of that architecture and the map of what is implemented; `README.md` is how to run it.
- **Two targets, one shared core.** `Core/` compiles into *both* the `Conduit` app and the `ConduitTunnel` extension — that split is the whole point, since the extension is a separate process that boots from the shared container with no help from the UI. Put engine code in `Core/`, views and the VPN controller in `Conduit/`, and nothing in `ConduitTunnel/` but the provider.
- **The engine runs without the extension.** `ProxyService` opens a local SOCKS5 + HTTP listener in-process, so the whole rule engine is exercisable on the simulator via `curl -x`. The extension needs a signed `packet-tunnel-provider` entitlement; don't assume it can be tested here.
- **Outbound dials must set `preferNoProxies`** on their `NWParameters`. Network framework otherwise routes our own outbound connections through the system proxy, which breaks plain HTTP and would loop the tunnel into its own listener.
- **Configuration is one `Codable` document** (`Profile`), read and written through `ProfileStore`. Nothing else may persist state — the extension can only see what is in that file.
- **Adding a protocol:** add a case to `ProxyProtocol`, an `Outbound` implementation, a branch in `OutboundFactory`, and parsing in `ProxyURI`. If it can't be dialled, say so via `canDial` rather than failing at runtime.

### Aloud (`apps/ios-aloud`)

- **Aloud** — a text-to-speech reading app: import anything, listen to it, watch each word highlight as it is spoken. No network, no account; voices come from the device. `apps/ios-aloud/ARCHITECTURE.md` analyses the architecture a Speechify-class app is forced into and maps what is implemented; `README.md` is how to run it.
- Background reading: `docs/ios-speech/` covers the iOS speech APIs and the build order with code; `apps/ios-aloud/ARCHITECTURE.md` covers why the architecture is shaped this way.
- **`SpeechTimeline` is the centre of the app.** Word and sentence *speech marks* — character ranges into the text plus millisecond offsets into the audio — are what the highlight, the scrubber and tap-to-seek are all lookups in. Anything that needs to relate text to audio goes through it, never through a second timing source.
- **Two engines, one `SpeechEngine` protocol.** `PrerenderedEngine` synthesises to AAC up front and keeps marks (seekable); `LiveEngine` speaks straight from `AVSpeechSynthesizer` (instant, unseekable). Views bind only to `ReaderController`, so neither engine is visible to the UI — that seam is where a cloud voice would slot in.
- **Marks are made in `speech/speech-renderer.swift`**, preferring `willSpeak(marker:)`'s `byteSampleOffset` (iOS 17+) and falling back to counting frames against `willSpeakRangeOfSpeechString`. Do not reach for `write(_:toBufferCallback:toMarkerCallback:)` — its marker callback never fires for Apple's built-in voices. Only `.word` marks are emitted, so sentences come from `NLTokenizer`. Render at `AVSpeechUtteranceDefaultSpeechRate` only: the timeline must stay in 1× time, because playback speed is applied downstream by `AVAudioUnitTimePitch` and must never invalidate a mark.
- **No backend, ever.** The speech path must stay entirely on-device; the only outbound connection in the app is the `URLSession` fetch in `text/article-extractor.swift` for a URL the user pasted. Do not introduce a server dependency for synthesis, marks, OCR or the library.
- **Some voices cannot be pre-rendered.** Personal Voice refuses `AVSpeechSynthesizer.write` and speaks aloud instead of returning buffers, so it can only play live. That is modelled as `AVSpeechSynthesisVoice.canPrerender` and resolved in `EngineKind.resolved(preference:for:)` — never special-case it inside an engine.
- **Reading position is a character offset**, never a word index or a timestamp — those belong to one render in one voice, and changing voice throws the timeline away.
- Adding an import format means adding one file under `text/` that returns plain text plus a `DocumentSource` case. Nothing downstream may learn where text came from.

### Margin (`apps/ios-margin`)

- **Margin** — a private journal built on **Foundation Models**, Apple's on-device LLM (iOS 26). It extracts structured observations from an entry, streams a reflection back, and searches earlier entries to write it. No account, no key, no network. `apps/ios-margin/ARCHITECTURE.md` argues why an on-device model inverts the architecture every cloud-LLM app uses; `README.md` is how to run it.
- **Written against the iOS 26 SDK and never compiled.** This machine has Xcode 16.2 / iOS 18.2, so `import FoundationModels` does not resolve. Verified: `xcodegen generate` passes, every file parses, and the app type-checks against a hand-written stub of the framework surface. Four likely API-drift points are flagged **⚠ Verify** in the docs. Do not claim anything here was run — and when Xcode 26 lands, replace the banners rather than deleting them.
- Background reading: `docs/ios-foundation-models/` covers the framework itself — every API and its gotcha (`01`), the build order (`02`), and how to get usable output from a small model (`03`).
- **`entry.swift` and `entry-store.swift` must never import `FoundationModels`.** The journal is complete on a device without Apple Intelligence; everything the model does is additive. That layering is the architecture, not a fallback. (`models/extraction.swift` does import it — the `@Generable` schemas live there by design, alongside the types they describe.)
- **The schema is the prompt.** `models/extraction.swift` holds the `@Generable` types, and **property order is generation order** — fields are ordered observation → judgement → summary so the model reasons before it concludes. Reordering a struct is the highest-leverage quality change available; reach for it before rewriting instructions.
- **No user-supplied text may appear in `intelligence/session-factory.swift`.** `Instructions` are a privilege boundary, not a style choice. Entry text reaches the model only through `Prompt`, via `SessionFactory.fenced`.
- **Response streams yield whole-value snapshots, not deltas.** Assign, never append — `ReflectionWriter.apply(snapshot:)` exists so every stream loop visibly obeys that.
- **The context window is 4,096 tokens for everything** — instructions, transcript, tool output, and the answer. `ReflectionWriter.reseat` is the recovery, and the digest must be generated by the session that overflowed, since it is the only thing holding the transcript.
- Adding a second product on this layer reuses the *mechanism* in `intelligence/`, not the text. Measured against `apps/ios-diction`: availability observation and error classification port almost line-for-line, but every user-facing string is rewritten and `session-factory.swift` is rewritten wholesale, because instructions are the most product-specific thing in an app. See `apps/ios-diction/ARCHITECTURE.md` §6 for the numbers.

### Diction (`apps/ios-diction`)

- **Diction** — a workbench for **model-directed speech**. The on-device model works out which spans of a passage are read aloud differently from how they are written (`$1,400` → "fourteen hundred dollars"), and `AVSpeechSynthesizer` reads the result. `ARCHITECTURE.md` is the analysis; `README.md` is how to run it and which of three verification tiers each file reached.
- **Foundation Models cannot do text-to-speech.** No audio output of any kind. The only seam is upstream of `AVSpeechSynthesizer`, which is what this app occupies. Do not add a "speak" call to the framework layer — it does not exist. `docs/ios-foundation-models/04-directing-speech.md` is the write-up.
- **Never ask the model for character offsets.** The `@Generable` schema (`models/spoken-form.swift`) asks for `written`/`spoken` *pairs*; `speech/alignment-builder.swift` searches the user's text to find where they are. Offsets are arithmetic, and a 3B model's off-by-two silently corrupts every highlight after it. This generalises: whenever a model's answer must map to a position in a document, have it identify the target by content and locate it in Swift.
- **A substitution whose `written` is not found verbatim is dropped**, and the count surfaced as `Passage.rejectedCount`. Free hallucination filter; do not silence it.
- **`speech/alignment.swift` and `alignment-builder.swift` are executed and asserted** (33 checks, run on this machine). If you change the offset maths, re-run the harness — it is the only code in either FM app that can actually be tested here.
- **The translation between spoken and original coordinates happens only in `Speaker.handleWillSpeak`.** Nothing above it may learn the text was rewritten. `Alignment.identity(for:)` is what makes "read as written" and "read as directed" one code path.
- Substitutions resolve against the whole passage after chunking, so a chunking bug costs a missed expansion and can never cause a wrong highlight. Preserve that property.
- **The four prosody levers are deliberately unset** — `pitchMultiplier`, `volume`, `preUtteranceDelay`, `postUtteranceDelay`. They are named in `speech/speaker.swift`. Model-directed *delivery* is the scoped-out next step, along with `AVSpeechSynthesisIPANotationAttribute`.

## LLM models & providers (`packages/ai`)

- **`packages/ai` is the single source of truth for which models exist.** Nothing outside it names a model or a provider SDK.
- **Split across two modules, deliberately** — the CLI imports the registry (for the `/model` picker and the footer label) and must not drag provider SDKs into the TUI:
  - `src/models.ts` — **metadata only, SDK-free, safe to import anywhere**: the flat `models` array (`{ id, provider, label, pricing }`), `ModelId`, `DEFAULT_MODEL_ID`, `getModel()`, `getCodingAgentProviderLabel()`, and the credit maths (`creditsForUsage`, `estimateRequestCredits`, `creditRatePer1k`).
  - `src/provider.ts` (`@arthurcode/ai/provider`) — **the factory**, and the only place `@ai-sdk/*` is imported: a `providers` map keyed by `ModelProvider` plus `resolveModel(modelId)` → `{ model, providerOptions }`. Server-side only.
- **Which model runs is an argument, not a constant.** `createChatAgent({ modelId })` calls `resolveModel` itself, so a user-chosen model travels as a single string: CLI picker → request body → `chatAgent(userId, modelId)` → agent. Nothing instantiates `anthropic(...)`/`openai(...)` outside `provider.ts`.
- **Requests are billed by the tokens they use, priced from the registry.** `pricing` is the provider's list price in USD per 1M tokens; `creditsForUsage` converts a request's tokens to credits (2× `MARKUP`, `CREDIT_VALUE_USD` = $0.02, rounded *up* to 0.01 — fractions are fine, Polar sums consumption as a decimal). The server gates on `estimateRequestCredits` before a request (402 when the balance can't cover a typical one) and debits `creditsForUsage` from the agent's usage sink after it (`spendCredits` in `apps/server/src/credits.ts`). Each request is billed on its own, and a turn that calls tools is several requests. **A new model needs its list price** — there is no fallback rate.
- Unknown ids are rejected **at request validation** (`codingAgentModelIdSchema`, a union built from the registry) with a 400; `resolveModel` throwing is the backstop.
- Each `providers` entry is `{ model: (id) => LanguageModel, providerOptions }`. `providerOptions` is per-provider request config (extended thinking / reasoning) passed through to the agent; type each block with the provider's own options type via `satisfies` (`AnthropicLanguageModelOptions`, `GoogleLanguageModelOptions`, `OpenAILanguageModelResponsesOptions`) so a typo is a compile error.
- **Pin `@ai-sdk/<provider>` to the 3.x line.** 4.x emits `LanguageModelV4`, which `ai@6`'s `LanguageModel` type doesn't accept — `bun add @ai-sdk/foo` grabs 4.x and fails to compile.
- **API keys never live in code or git.** Each SDK reads its own env var (`ANTHROPIC_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`). Put real keys in `apps/server/.env` (gitignored); document every var in the committed `.env.example`. A turn fails only if *its* model's provider has no key, so set one per provider you want selectable.
- Add a provider: `bun add @ai-sdk/<provider>@^3` (in `packages/ai`), add an entry to the `providers` map in `provider.ts`, extend `ModelProvider` + `PROVIDER_LABELS` + list its models (with their `pricing`) in `models.ts`, and document its key var in `.env.example`. No server or CLI changes needed.

## Chat turns (`POST /sessions/:id/messages`)

- **Streaming is the AI SDK's UI message stream, end to end** — `toUIMessageStreamResponse` on the server, `@ai-sdk/react`'s `useChat` (wrapped by `useChatAgent`) in the CLI. It runs fine under Bun/OpenTUI and it's what drives the client-side tool loop (`onToolCall` → `addToolOutput` → `sendAutomaticallyWhen`); don't replace it with a hand-rolled SSE protocol.
- **Reply metadata has one schema**, `@arthurcode/ai/metadata`: `modelId`/`modeId` stamped on `start`, `durationMs` on `finish` (accumulated across a tool loop's requests), `interrupted`, `error`. The server writes it, `BotMessage` reads it. Add a field there, not ad hoc.
- **The reply is upserted** (`persistChat`'s `reply`). A tool loop *continues* the same assistant message across requests; inserting with `skipDuplicates` would keep only the first, truncated version.
- **What goes back to the model is filtered** (`historyForModel` in `@arthurcode/ai/history`): failed replies and replies with no text or tool call stay on screen but never become context, and `convertToModelMessages` runs with `ignoreIncompleteToolCalls`. Providers reject an empty assistant turn and a tool call with no result.
- **A turn runs on what it was sent under** (`TurnConfig` in `apps/cli/src/lib/chat-config.tsx`): the model and mode selected when Enter was pressed travel with the message (router state from Home through `/sessions/new`, then the message's own metadata) and every request of the turn's tool loop sends them. Tab or `/model` mid-turn changes the *next* message. A user message is drawn in its mode's colour.
- **The tool loop runs on the CLI, one request per model step, and is capped at `MAX_TURN_STEPS` (50)** in `@arthurcode/ai/react` — the server's `stopWhen` never fires, since its agent stops at every tool call. At the cap the turn stops and the screen says so; another message carries on.
- **`onToolCall` must not `await addToolOutput`.** The SDK awaits `onToolCall` inside its stream processing, and `addToolOutput` queues behind that processing — awaiting it deadlocks the turn. It also means status stays `streaming` while a tool runs.
- **Interrupting** (Esc, or sending mid-turn) ends the tool loop, kills a running `bash` command (`stopRunningTools`), and aborts the request. The server passes `c.req.raw.signal` to the agent so the model call is cancelled, and `consumeSseStream: consumeStream` so `onFinish` still runs after the client is gone; the partial reply is saved marked `interrupted` (or dropped if no token arrived) and billed at the typical-request estimate, since an aborted call never reports usage. **After `stop()`, don't touch the reply or send again until the turn has settled** (`status` idle and `toolsRunning` false): the SDK may still write the old reply, and a request started before then lands it on top of the new one — duplicated messages and a crash. The chat screen's `stopping` state does this waiting.
- **A failed turn is saved, not lost**: `onError` returns the provider's message to the client and `onFinish` stores the reply with `metadata.error`. Never save an assistant message with zero parts — it fails `safeValidateUIMessages` and makes the whole session unopenable.

## Agent tools (`packages/ai/src/tools`)

- **Every tool is its own module**: `tools/<name>/definition.ts` (name, description, Zod input/output schemas) and `tools/<name>/execute.ts` (the implementation). The split is the server/CLI boundary: the server only *declares* tools (no `execute`), so each call streams to the CLI, which runs it against the directory `arthurcode` was launched from. `tools/index.ts` collects the definitions and is server-safe; `tools/runtime.ts` collects the executors and is CLI-only. **A definition must never import Node, Bun, or `../workspace`** — that is what keeps filesystem and shell code out of the server bundle.
- **Add a tool in four steps:** write `<name>/definition.ts`, write `<name>/execute.ts` (wrap the body in `executor(definition.inputSchema, …)` so model input is validated before it runs), register the definition in `tools/index.ts` and the executor in `tools/runtime.ts`, then grant it to a mode in `modes.ts`. Forgetting the executor is a compile error (the mapped type in `runtime.ts`); forgetting the mode just means no mode offers it.
- **Every file-tool path goes through `resolveWithinCwd`** (`tools/workspace.ts`): lexical `..`/absolute rejection plus a realpath check against the nearest existing ancestor, so a symlink can't escape either. A rejected path throws, and the throw reaches the model as an `output-error` it can recover from.
- **`bash` is not confined, and can't be** — a command is not a path. Its containment is the mode (plan mode never offers it), its instructions, and its limits: it runs detached in its own process group with no stdin and no controlling terminal, so a timeout kills everything it started and a password prompt fails instead of grabbing the TUI's keyboard; each stream keeps its first and last 15k characters; anything still running is killed when the CLI exits. There is no per-command approval prompt.
- `grep` and `glob` are pure Bun, not ripgrep, so they work with nothing installed. Both walk the tree with `tools/walk.ts`, which skips hidden entries (including `.env`), `node_modules`, `dist`, `build` and symlinks; `grep` also skips binaries and files over `MAX_READ_BYTES`. `grep` stops at 100 matches and `glob` at 200 files, each with `truncated: true`.

## RPC between apps

- All server↔CLI traffic goes through Hono's typed RPC client at `apps/cli/src/lib/client.ts` (`hc<AppType>(...)`). Do **not** call our own server with raw `fetch` — the typed client is already wired up and gives end-to-end type inference for free.
- **Every request is authenticated by `authedFetch`** (`client.ts`): bearer attached, and on a 401 the token is refreshed and the request retried once. The RPC client uses it, and so does the streaming chat turn (passed as `useChatAgent`'s `fetch`) — never attach the bearer by hand. A refresh token Clerk refuses (`invalid_grant`) clears the saved session; a network failure keeps it. The server's 401 bodies say "run /login", so the CLI can show them as they are.
- Prefer `c.json({...})` on the server over `c.text(...)`. JSON lets the response shape flow into `await res.json()` on the client with full type inference; `c.text(...)` collapses to `Promise<string>` with no field info. Reserve `c.text(...)` for routes that are *meant* to be opened directly in a browser as plain text.
- Adding a new endpoint: create `routes/<name>/` (copy `routes/sessions/` or `routes/health/`) and chain a `.route('/<name>', <group>)` onto the server's `app` in `app.ts`. `AppType` updates automatically; the client gains the typed methods (e.g., `client.newroute.$get()`) with no extra wiring.
- When you need a route's URL as a value (display, copy-to-clipboard, redirect targets, logging), derive it from the typed client: `client.<route>.$url()`. Do **not** read `process.env.SERVER_URL` yourself, concatenate base URLs by hand, or hardcode strings. The base URL lives in exactly one place (`apps/cli/src/lib/client.ts`, the only file that reads `SERVER_URL`); `$url()` keeps every consumer in sync with it automatically.
- **The published npm package is a generated manifest, not `apps/cli/package.json`.** `scripts/build.ts` writes `dist/package.json` (name `arthurcode`, `bin`, and only the `EXTERNAL` deps), and `bun run publish:cli` publishes from `dist/`. The dev manifest can't be published — it carries `workspace:*` deps that don't resolve on npm. So a new **runtime** dependency must either stay bundled (default) or be added to `EXTERNAL`, which is what feeds the published `dependencies`.
- **Config lives in `~/.config/arthurcode/`** (created `0700`; `config.json` for preferences, `credentials.json` at `0600` for tokens, deleted by `/logout`). The directory was `litecode` before; `migrateLegacyConfigDir()` in `config.ts` moves the old files across once, lazily, and never overwrites existing ones.
- **Server address resolves in three steps**, in `client.ts`: runtime `SERVER_URL` → build-injected `BUILD_SERVER_URL` → `http://127.0.0.1:3000`. `bun run build:cli` reads `SERVER_URL` from the repo-root `.env` (via `--env-file=../../.env`) and injects it as `BUILD_SERVER_URL` through Bun's `define` (see `apps/cli/scripts/build.ts`), so an installed binary needs no `.env` and no environment at all — yet a runtime `SERVER_URL` still overrides it without a rebuild. Inject via the `process.env.` form, never a bare identifier: a bare one throws `ReferenceError` when running from source instead of reading as `undefined`.

## Validation

- Validate data crossing a trust boundary with **Zod schemas**, never an unchecked `as` cast — a cast lies to the type checker, a schema verifies at runtime and narrows the type honestly. `zod` is a dependency of both `apps/server` and `apps/cli`.
- **Server (request bodies):** pass `rejectInvalid` (`apps/server/src/validation.ts`) as every validator's hook — `zValidator('json', schema, rejectInvalid)` — so a bad request is a 400 with a readable `{ error }` like every other failure, not zod's raw error object. Then `@hono/zod-validator`'s `zValidator('json', schema)` middleware, then read the typed result via `c.req.valid('json')`. Keep the schema in the route group's `schema.ts` (see `apps/server/src/routes/sessions/`).
- **Client (untyped inputs):** parse with `schema.safeParse(value)` and fall back gracefully when `!success`. Applies to anything the type system can't vouch for — React Router `location.state` (typed `any`) and other external/untyped payloads (see `apps/cli/src/screens/chat.tsx`).

## Theming (`apps/cli/src/lib/theme.tsx`)

- **Never hardcode a colour** in a component (`fg="red"`, `backgroundColor="#1e1e2e"`, `"cyan"`, `rgba(...)`). Every colour lives in the `Theme` in `theme.tsx`, named by *role* (`danger`, `accent`, `planAccent`, `success`, `muted`, `background`, `selectionBackground`, `surface`, `scrim`), not by hue. Values are CSS colour names or hex — `#rrggbbaa` for translucency. **Never `rgba(...)`**: OpenTUI doesn't parse it and paints opaque magenta instead. Read it with `const theme = useTheme()` and paint with the token (`fg={theme.danger}`).
- **Anything that shows the current mode paints with `modeAccent(theme, modeId)`** — `planAccent` in plan mode, `accent` otherwise. Today that's the input's left rule, the mode label under it, and the session spinner, which all change together on Tab.
- `theme.tsx` is the whole system: the `Theme` type, the palette objects (`defaultTheme`, plus Catppuccin Mocha, Dracula, Nord, Gruvbox and Tokyo Night mapped onto the same roles), the `themes` registry, `ThemeProvider`, `useTheme` (the palette), and `useThemeControls` (the active name + setter). Add a colour by extending `Theme` and every palette; add a theme by writing another object of that shape and registering it in `themes` — no component changes, and it shows up in the `/theme` picker automatically.
- **Selecting a theme:** the starting theme is resolved (via `resolveThemeName`) with precedence `initialTheme` prop (tests) > persisted config (`~/.config/litecode/config.json`) > `CLI_THEME` env (first-run default) > `default`. At runtime the `/theme` command opens a picker (`ThemeDialog`): highlighting previews with `setTheme(name)` (session-only), selecting commits with `saveTheme(name)` which also persists to the config file. Document new env names in `apps/cli/.env.example`.
- **Persistence** lives in `lib/config.ts`: a minimal XDG JSON config (`readConfig` / `writeConfig`) validated with Zod (the file is untrusted external input — never `as`-cast it). Only `saveTheme` writes; previews don't, so browsing themes doesn't thrash the file. Add a persisted preference by extending `configSchema` and calling `writeConfig({ … })`.
- `ThemeProvider` wraps the app in `index.tsx` and holds the active name in state (so switching re-renders every consumer). It provides two contexts: the palette (`useTheme`) and the controls (`useThemeControls`). The palette context is seeded with `defaultTheme`, so `useTheme()` is safe even for a component rendered outside the provider — unlike `useThemeControls`, whose setter has no sensible default and throws if used outside.
- Text *attributes* (`TextAttributes.DIM` / `BOLD`) are styling, not colour — leave them inline.

## OpenTUI gotchas

- `<textarea>` in `@opentui/react@0.2.15` is **uncontrolled**. Real props: `initialValue`, `placeholder`, `focused`, `onSubmit`, `onContentChange`, `onCursorChange`, `onKeyDown`. There is no `value` / `onChange`. The OpenTUI skill's `inputs.md` example is wrong on this — trust the installed `.d.ts`.
- **Reading textarea content**: use a ref and read `.plainText` on submit. Do not mirror the value into React state — the textarea owns it.
  ```tsx
  import { useRef } from "react";
  import type { TextareaRenderable } from "@opentui/core";

  const ref = useRef<TextareaRenderable>(null);
  <textarea ref={ref} onSubmit={() => handle(ref.current?.plainText)} focused />
  ```
- Inputs must have `focused` to receive keystrokes.
- Never call `process.exit()` — use `renderer.destroy()`.

## Networking

- Bun's `fetch` honors `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` from the environment. If a developer has a proxy set in their shell, requests to localhost get routed through it too — typically failing with `[502] <empty>` because the proxy can't handle loopback. Curl bypasses proxies for loopback automatically; Bun does not unless told.
- `apps/cli/.env` sets `NO_PROXY=localhost,127.0.0.1` to exempt local server calls. The file is gitignored (`.env` is in the root `.gitignore`). On a fresh clone, copy the committed example: `cp apps/cli/.env.example apps/cli/.env`.

## Other conventions

- No tests. Don't add test files or test scripts unless explicitly asked.
- Don't fire-and-forget promises with the `void` operator or a `void (async () => {…})()` IIFE. Define a named function and invoke it normally (`startSession(text)`, not `void startSession(text)`). Where a type insists on a non-promise return — a React effect cleanup, an `onSubmit: (t) => void` prop — use a block-body arrow that calls it as a statement (`() => { stop(); }`), not the `void` operator.
