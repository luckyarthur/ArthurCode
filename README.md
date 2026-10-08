# ArthurCode

A coding agent that runs in your terminal. A TUI client talks to a local HTTP
server over a typed RPC boundary; the server owns the model providers, the
database, and billing, while file edits execute on your machine against the
directory you launched from.

The CLI installs as the `arthurcode` command.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/luckyarthur/ArthurCode/main/install.sh | sh
```

This downloads the release tarball for your platform, unpacks it to
`~/.local/share/arthurcode`, and links `arthurcode` into `~/.local/bin`. The
tarball carries its own dependencies, including OpenTUI's native library, so no
package manager is involved.

While the repository is private, both the script URL and the release assets
require authentication — install by cloning, or run the installer with the
[GitHub CLI](https://cli.github.com) signed in (`gh auth login`), which it
falls back to automatically.

Or, if you'd rather go through npm:

```bash
bunx arthurcode
```
```bash
bun install -g arthurcode
```

Requires [Bun](https://bun.sh) — the CLI uses Bun's runtime APIs, so Node can't
run it. The published binary talks to whichever server was baked in at build
time; override per-run with `SERVER_URL=https://… arthurcode`.

The rest of this document covers running the project from source.

## Requirements

| | |
|---|---|
| **[Bun](https://bun.sh) 1.3+** | Runtime, package manager, and script runner. There is no build step — Bun executes `.ts`/`.tsx` directly. Never use `node`/`npm`/`npx`. |
| **PostgreSQL 17** | Conversation storage. A `docker-compose.yml` at the repo root provides one; any local Postgres works if you point `DATABASE_URL` at it. |
| **API keys** | At least one model provider. Clerk is required for auth, Polar only if you exercise billing. See [Environment](#environment). |

## Packages and apps

Workspaces live under `apps/*` (deployable end-products) and `packages/*`
(shared libraries).

| Package | What it does |
|---|---|
| `@arthurcode/cli` | The terminal client (OpenTUI + React). Owns the chat UI, slash commands, dialogs, theming, and browser OAuth login. Ships the `arthurcode` binary. |
| `@arthurcode/server` | Hono HTTP API: chat streaming, sessions, billing, usage, health. Verifies Clerk tokens and scopes every route to a user. |
| `@arthurcode/ai` | The agent itself — instructions, tool schemas, and the client-side tool executors — plus the model registry (`/models`) and provider factory (`/provider`). The single source of truth for which models exist. |
| `@arthurcode/database` | Prisma schema and generated types; the shared Postgres client is the `/client` entry. |
| `@arthurcode/payments` | Polar wrapper: start a checkout, read a credit balance, spend credits. Server-side only. |
| `@arthurcode/shared` | Constants and small rules both apps need, like how a session's title is cut from its first message. |

The CLI depends on the server for **types only** (`import type { AppType }`),
which is erased at build — no server code ships in the client.

## Environment

Four packages read their own `.env`, each with a committed `.env.example` that
documents every variable. Copy the ones you need:

```bash
cp apps/server/.env.example apps/server/.env
cp apps/cli/.env.example apps/cli/.env
cp packages/database/.env.example packages/database/.env
cp packages/payments/.env.example packages/payments/.env
```

Fill in the values described in those files. All `.env` files are gitignored;
keys never live in code. In short: the server needs a database URL, a Clerk
issuer, and a key for each model provider you want selectable; the CLI needs the
matching Clerk issuer and OAuth client id; payments needs Polar credentials.

## Install

```bash
bun install
```

Then generate the Prisma client:

```bash
bun run db:generate
```

> This step is required. The `postinstall` hook that would do it automatically
> fails under Node with `ERR_REQUIRE_ESM`, because `prisma generate` shells out
> to Node rather than Bun. The script above passes `--bun` and works.

## Database

Start Postgres and apply the schema:

```bash
docker compose up -d postgres
```
```bash
bun run db:push
```

`db:push` syncs `packages/database/prisma/schema.prisma` to the database. It is
destructive when a change can't be applied in place — it will tell you and
require `--force-reset`, which drops all data. Only do that against a
development database.

Inspect the data with `bun run db:studio`.

## Running locally

Two processes. In one terminal:

```bash
bun run dev:server
```

In another:

```bash
bun run dev:cli
```

The server listens on `http://localhost:3000` (override with `PORT`). Both `dev`
scripts watch and reload; `bun run server` and `bun run cli` run without
watching.

Type-check every workspace:

```bash
bun run check
```

## Installing the CLI globally

To run the agent in any directory, build the binary and link it once:

```bash
bun run build:cli && cd apps/cli && bun link
```

`build:cli` emits two files: `dist/index.bundle.js` (the code) and
`dist/index.js` (a one-line shebang wrapper, marked executable).
`package.json`'s `bin` points at the wrapper, so `bun link` puts `arthurcode` on
your `PATH`. Then, with the server running:

```bash
cd ~/your/project && arthurcode
```

The directory you launch from becomes the agent's workspace root — file tools
are confined to it. The CLI loads its own `apps/cli/.env`, so configuration
travels with the install rather than depending on your current directory.

Because the linked binary is the built output, **re-run `bun run build:cli`
after changing CLI source**. For day-to-day work use `bun run dev:cli`, which
runs straight from source with no build step.

### Pointing the CLI at a deployed server

The server address resolves in three steps, first match wins:

1. `SERVER_URL` in the environment at runtime
2. the value baked in at build time
3. `http://127.0.0.1:3000`

To bake one in, put `SERVER_URL` (protocol, no trailing slash) in the
**repo-root** `.env` — see [`.env.example`](.env.example) — and run
`bun run build:cli`. The build prints which server it embedded. A binary built
this way needs no `.env` and no environment set, so it works for someone who
just installs it; and because step 1 still applies, they can point it elsewhere
with `SERVER_URL=… arthurcode` without rebuilding.

> Two details the build encodes, both learned the hard way. The shebang lives in
> a wrapper we generate rather than in a bundler banner, so it is guaranteed to
> be the first byte of the file. And `@opentui/*` is left external: it loads a
> platform-native sidecar, and bundling it makes that resolve against Bun's
> global cache, which can hold a different version than the one installed here —
> the mismatch fails at startup with a missing-symbol error.

### Cutting a release

```bash
bun run package:cli
```

Builds the CLI and writes `release/arthurcode-<os>-<arch>.tgz`, containing
`dist/` plus an installed dependency tree (OpenTUI, its platform-native
sidecar, React). The tarball is **platform-specific**, so run this once per
platform you support and upload the results as GitHub Release assets —
`install.sh` fetches the one matching the user's machine by that filename.

Set `SERVER_URL` in the root `.env` first; the build prints which server it
embedded.

### Standalone binary

`bun link` requires this repo to stay checked out. For a copy that runs on its
own:

```bash
cd apps/cli && bun run build:standalone
```

This produces `dist/arthurcode` (~69 MB) via `bun build --compile`, which embeds
the OpenTUI native library rather than resolving it at runtime.

## Using it

Type a message to start a session. Slash commands (press `/` for the list):

| Command | |
|---|---|
| `/login`, `/logout` | Browser sign-in via Clerk (PKCE, no client secret stored). |
| `/model` | Switch models, mid-session; shows each one's credit rate per 1k tokens. |
| `/sessions` | Reopen a saved session, with its full history — messages, reasoning, and every tool call. |
| `/mode` | Switch between build (reads, edits, and runs shell commands) and plan (read and search only). |
| `/upgrade`, `/usage` | Buy credits; show remaining balance. |
| `/theme` | Switch color theme, with live preview. |
| `/new`, `/exit` | Start a new chat; quit. |

Type `@` to mention a file from the workspace.

Every route that touches user data requires authentication, so run `/login`
before chatting — an unauthenticated request returns 401, and a request without
enough credits returns 402 with a prompt to run `/upgrade`.

Each request is billed for the tokens it uses, at the rate `/model` shows; $20
buys 1,000 credits. A turn that calls tools is several requests, each billed for
its own tokens.
