import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Builds the `arthurcode` binary. Run via `bun run build:cli`, which passes
// --env-file=../../.env so the repo-root .env is loaded before this executes
// (a missing file is not an error, so an unconfigured checkout still builds).
//
// Output is two files:
//   dist/index.bundle.js — the actual bundled code
//   dist/index.js        — a one-line shebang wrapper, marked executable
//
// Why a wrapper rather than putting the shebang on the bundle: keeping the
// shebang in a file we generate ourselves means it is always the first byte of
// the file, independent of whatever the bundler emits at the top.
//
// Why @opentui is external: it loads a platform-native sidecar
// (@opentui/core-<platform>/libopentui.dylib). Bundling it makes that resolve
// against Bun's global install cache, which can hold a *different* version than
// the one installed here — the mismatch fails at startup with a missing-symbol
// error. Left external, it resolves from apps/cli/node_modules and gets the
// version this package actually depends on.
const CLI_DIR = join(import.meta.dir, "..");
const OUT_DIR = join(CLI_DIR, "dist");

// The server address to travel with the binary. Injected as BUILD_SERVER_URL so
// it stays *below* a runtime SERVER_URL in client.ts's priority order — baking a
// value in must not stop someone from pointing an installed binary elsewhere.
// Undefined when unset, which client.ts falls through to its default.
const buildServerUrl = process.env.SERVER_URL?.replace(/\/+$/, "");

// Left out of the bundle, so these are the published package's real
// dependencies — the generated manifest below reads this same list.
const EXTERNAL = ["@opentui/core", "@opentui/react"];

const result = await Bun.build({
  entrypoints: [join(CLI_DIR, "src", "index.tsx")],
  outdir: OUT_DIR,
  target: "bun",
  naming: { entry: "index.bundle.js" },
  external: EXTERNAL,
  // Substituted textually into the bundle. Using the `process.env.` form (rather
  // than a bare identifier) means the expression is simply `undefined` when
  // running from source, instead of throwing a ReferenceError.
  define: buildServerUrl
    ? { "process.env.BUILD_SERVER_URL": JSON.stringify(buildServerUrl) }
    : {},
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const wrapper = join(OUT_DIR, "index.js");
writeFileSync(wrapper, '#!/usr/bin/env bun\nimport "./index.bundle.js";\n');
chmodSync(wrapper, 0o755);

// The manifest we publish. It is generated rather than reusing
// apps/cli/package.json, which cannot go to npm: that one depends on
// @arthurcode/* at `workspace:*` (unresolvable outside this repo) plus a dozen
// packages the bundler already inlined. Everything here is derived from the dev
// manifest so versions can't drift.
//
// Publish from dist/ (`npm publish apps/cli/dist`), so the tarball is exactly
// these three files — no source, no .env.
const devManifest = (await Bun.file(join(CLI_DIR, "package.json")).json()) as {
  version: string;
  dependencies: Record<string, string>;
};

// What stayed external at bundle time, plus react: @opentui/react declares it
// as a *peer* and imports it at runtime from its own node_modules, so it has to
// be installed alongside. npm happens to auto-install peers, but relying on that
// leaves the release tarball (which vendors this tree) broken — declare it.
const runtimeDeps = Object.fromEntries(
  [...EXTERNAL, "react"].map((name) => [name, devManifest.dependencies[name]]),
);

writeFileSync(
  join(OUT_DIR, "package.json"),
  `${JSON.stringify(
    {
      name: "arthurcode",
      version: devManifest.version,
      description: "A coding agent that runs in your terminal.",
      license: "MIT",
      type: "module",
      bin: { arthurcode: "./index.js" },
      dependencies: runtimeDeps,
      // Advisory only — npm won't enforce it — but the CLI genuinely requires
      // Bun at runtime (the bundle calls Bun.file/serve/write/inspect), so the
      // requirement belongs in the metadata as well as the README.
      engines: { bun: ">=1.3.0" },
    },
    null,
    2,
  )}\n`,
);

const bundle = Bun.file(join(OUT_DIR, "index.bundle.js"));
console.log(
  `built dist/index.bundle.js (${(bundle.size / 1024 / 1024).toFixed(2)} MB) + dist/index.js (executable wrapper)`,
);
console.log(
  buildServerUrl
    ? `server baked in: ${buildServerUrl}`
    : "server not baked in (SERVER_URL unset) — the binary will use its default",
);
