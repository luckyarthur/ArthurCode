#!/usr/bin/env bun
// The `lightcode` command. `bun link` (run in apps/cli) symlinks this file onto
// PATH, so the TUI can be launched from any directory.
//
// It deliberately runs the TypeScript source rather than a bundle: Bun executes
// .tsx directly, so there's no build step to forget and no stale artifact. It
// also has to be this way — @opentui/core loads a platform-native package
// (@opentui/core-<platform>), which a plain `bun build` bundle cannot resolve
// from an output directory. For a copy that runs without this repo checked out,
// use `bun run build` instead (see package.json), which embeds the native pieces
// into a standalone executable.
//
// Nothing here reads its own location: the workspace is keyed off process.cwd(),
// so whichever directory you launch from becomes the agent's sandbox root.
import "../src/index.tsx";
