import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Builds the `lightcode` binary as two files:
//   dist/index.bundle.js — the actual bundled code
//   dist/index.js        — a one-line shebang wrapper, marked executable
//
// Why a wrapper rather than putting the shebang on the bundle: keeping the
// shebang in a file we generate ourselves means it is always the first byte of
// the file, independent of whatever the bundler decides to emit at the top.
// package.json's `bin` points at the wrapper.
//
// Why @opentui is external: it loads a platform-native sidecar
// (@opentui/core-<platform>/libopentui.dylib). Bundling it makes that resolve
// against Bun's global install cache, which can hold a *different* version than
// the one installed here — the mismatch fails at startup with a missing-symbol
// error. Left external, it resolves from apps/cli/node_modules and gets the
// version this package actually depends on.
const OUT_DIR = join(import.meta.dir, "dist");

const result = await Bun.build({
  entrypoints: [join(import.meta.dir, "src", "index.tsx")],
  outdir: OUT_DIR,
  target: "bun",
  naming: { entry: "index.bundle.js" },
  external: ["@opentui/core", "@opentui/react"],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const wrapper = join(OUT_DIR, "index.js");
writeFileSync(wrapper, '#!/usr/bin/env bun\nimport "./index.bundle.js";\n');
chmodSync(wrapper, 0o755);

const bundle = Bun.file(join(OUT_DIR, "index.bundle.js"));
console.log(
  `built dist/index.bundle.js (${(bundle.size / 1024 / 1024).toFixed(2)} MB) + dist/index.js (executable wrapper)`,
);
