// Runtime entrypoint — the package's "./tools/runtime" export. Pulls in Node/Bun
// and the cwd guardrail, so ONLY the CLI imports this (transitively, via the
// chat hook in ../react); the server stays on "." / "./tools" (schemas) and
// never loads filesystem code. Re-exports the schemas too, so a CLI consumer
// gets names, shapes, and executors from a single import.

import { realpathSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import {
  readFileToolDef,
  writeFileToolDef,
  editFileToolDef,
  listDirectoryToolDef,
  type ReadFileInput,
  type ReadFileOutput,
  type WriteFileInput,
  type WriteFileOutput,
  type EditFileInput,
  type EditFileOutput,
  type ListDirectoryInput,
  type ListDirectoryOutput,
} from "./index";

export * from "./index";

/* ------------------------------- cwd guardrail ---------------------------------- */

// The working directory is anchored once, at module load, to the directory the
// CLI was launched from. Every file tool resolves its path through
// `resolveWithinCwd`, the single guardrail keeping the agent inside this
// directory. This module is the package's runtime entrypoint and must never be
// pulled into the (filesystem-less) server's import graph.
const ROOT = process.cwd();
// realpath(ROOT) so the symlink comparison below is apples-to-apples even when
// the launch directory is itself reached through a symlink (e.g. /tmp on macOS).
const REAL_ROOT = realpathSync(ROOT);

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

/* --------------------------------- executors ----------------------------------- */

// Refuse to read very large files — they blow up the model's context and are
// rarely what's wanted. The model sees the thrown message and can adapt.
const MAX_READ_BYTES = 256 * 1024;

export async function readFile(input: ReadFileInput): Promise<ReadFileOutput> {
  const abs = resolveWithinCwd(input.path);
  const file = Bun.file(abs);
  if (!(await file.exists())) {
    throw new Error(`File not found: ${input.path}`);
  }
  if (file.size > MAX_READ_BYTES) {
    throw new Error(
      `File too large to read: ${input.path} (${file.size} bytes, max ${MAX_READ_BYTES}).`,
    );
  }
  return { path: input.path, content: await file.text() };
}

export async function writeFile(
  input: WriteFileInput,
): Promise<WriteFileOutput> {
  const abs = resolveWithinCwd(input.path);
  // Create missing parent dirs. They are necessarily within the working
  // directory because `abs` already passed the guardrail and the parent is a
  // prefix of it.
  await mkdir(dirname(abs), { recursive: true });
  const bytesWritten = await Bun.write(abs, input.content);
  return { path: input.path, bytesWritten };
}

function countOccurrences(haystack: string, needle: string): number {
  // needle is guaranteed non-empty by the schema (min length 1), so
  // split().length - 1 is a safe occurrence count.
  return haystack.split(needle).length - 1;
}

export async function editFile(input: EditFileInput): Promise<EditFileOutput> {
  const abs = resolveWithinCwd(input.path);
  const file = Bun.file(abs);
  if (!(await file.exists())) {
    throw new Error(`File not found: ${input.path}`);
  }

  const content = await file.text();
  const { old_string, new_string, replace_all } = input;
  const count = countOccurrences(content, old_string);

  if (count === 0) {
    throw new Error(`old_string not found in ${input.path}.`);
  }
  if (count > 1 && !replace_all) {
    throw new Error(
      `old_string is not unique in ${input.path} (${count} matches). Add ` +
        `surrounding context to make it unique, or set replace_all.`,
    );
  }

  const updated = replace_all
    ? content.split(old_string).join(new_string)
    : content.replace(old_string, new_string);

  await Bun.write(abs, updated);
  return { path: input.path, replacements: replace_all ? count : 1 };
}

export async function listDirectory(
  input: ListDirectoryInput,
): Promise<ListDirectoryOutput> {
  // `path` is always present here: the schema defaults it to "." and the
  // dispatcher re-parses input through that schema before calling us.
  const abs = resolveWithinCwd(input.path);
  const dirents = await readdir(abs, { withFileTypes: true });
  const entries = dirents.map((d) => ({
    name: d.name,
    type: d.isDirectory() ? ("dir" as const) : ("file" as const),
  }));
  return { path: input.path, entries };
}

/* ---------------------------------- dispatch ----------------------------------- */

// One handler per tool name. Each re-validates the model-supplied input against
// the tool's inputSchema before running its executor — the wire is a trust
// boundary (AGENTS.md), so we parse rather than cast. Pairing each schema with
// its executor here keeps `executeTool` a plain dispatch + uniform error path.
const handlers: Record<string, (rawInput: unknown) => Promise<unknown>> = {
  [readFileToolDef.name]: (raw) => readFile(readFileToolDef.inputSchema.parse(raw)),
  [writeFileToolDef.name]: (raw) =>
    writeFile(writeFileToolDef.inputSchema.parse(raw)),
  [editFileToolDef.name]: (raw) => editFile(editFileToolDef.inputSchema.parse(raw)),
  [listDirectoryToolDef.name]: (raw) =>
    listDirectory(listDirectoryToolDef.inputSchema.parse(raw)),
};

// Run a tool by name against the local filesystem and return its output. Throws
// on an unknown tool, a schema-invalid input, or a guardrail/IO failure; the
// caller (the chat hook's onToolCall) turns any throw into a tool output-error
// so the model can see the failure and adapt.
export async function executeTool(
  name: string,
  input: unknown,
): Promise<unknown> {
  const handler = handlers[name];
  if (!handler) throw new Error(`Unknown tool: ${name}`);
  return handler(input);
}
