// The working directory every file tool operates in, and the guardrail that
// keeps them there. Pulls in node:fs and reads process.cwd() at load, so ONLY
// the executors (*/execute.ts, via ./runtime) import this — never a definition,
// which must stay loadable on the filesystem-less server.

import { realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

// The working directory is anchored once, at module load, to the directory the
// CLI was launched from. Every file tool resolves its path through
// `resolveWithinCwd`, the single guardrail keeping the agent inside this
// directory.
export const ROOT = process.cwd();
// realpath(ROOT) so the symlink comparison below is apples-to-apples even when
// the launch directory is itself reached through a symlink (e.g. /tmp on macOS).
const REAL_ROOT = realpathSync(ROOT);

// Refuse to load very large files — they blow up the model's context and are
// rarely what's wanted. read_file throws past this; grep skips the file.
export const MAX_READ_BYTES = 256 * 1024;

// Does `rel` (a path made relative to some base) point at or below that base, or
// does it climb out? `..`, `../x`, and absolute results all mean "escaped".
function escapes(rel: string): boolean {
  return rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel);
}

// realpath the deepest part of `target` that actually exists. For a file that
// does not exist yet (write_file), this returns the realpath of its nearest
// existing ancestor, which is what we need to detect a symlinked parent.
function realpathOfExistingPrefix(target: string): string {
  let current = target;
  for (;;) {
    try {
      return realpathSync(current);
    } catch {
      const parent = dirname(current);
      if (parent === current) return current; // reached the filesystem root
      current = parent;
    }
  }
}

/**
 * Resolve a model-supplied path against the working directory, rejecting any
 * path that would escape it. Returns the absolute path on success; throws on a
 * violation (the thrown message surfaces to the model as an output-error, so it
 * can adapt rather than crash the turn).
 *
 * Two layers:
 *   1. Lexical — resolve against ROOT and reject `..`/absolute escapes.
 *   2. Symlink — realpath the target (or its nearest existing ancestor) and
 *      reject if it lands outside realpath(ROOT), defeating symlinks that point
 *      out of the directory.
 *
 * This confines the *file* tools only. `bash` runs arbitrary commands and is not
 * — cannot be — held to it; see ./bash/execute.ts.
 */
export function resolveWithinCwd(inputPath: string): string {
  const target = resolve(ROOT, inputPath);

  if (escapes(relative(ROOT, target))) {
    throw new Error(
      `Path "${inputPath}" is outside the working directory and cannot be accessed.`,
    );
  }

  const realTarget = realpathOfExistingPrefix(target);
  if (escapes(relative(REAL_ROOT, realTarget))) {
    throw new Error(
      `Path "${inputPath}" resolves outside the working directory (via a symlink) and cannot be accessed.`,
    );
  }

  return target;
}
