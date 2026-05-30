import type { ReadFileInput, ReadFileOutput } from "@arthurcode/shared";
import { resolveWithinCwd } from "./cwd";

// Refuse to read very large files — they blow up the model's context and are
// rarely what's wanted. The model sees the thrown message and can adapt.
const MAX_BYTES = 256 * 1024;

export async function readFile(input: ReadFileInput): Promise<ReadFileOutput> {
  const abs = resolveWithinCwd(input.path);
  const file = Bun.file(abs);
  if (!(await file.exists())) {
    throw new Error(`File not found: ${input.path}`);
  }
  if (file.size > MAX_BYTES) {
    throw new Error(
      `File too large to read: ${input.path} (${file.size} bytes, max ${MAX_BYTES}).`,
    );
  }
  return { path: input.path, content: await file.text() };
}
