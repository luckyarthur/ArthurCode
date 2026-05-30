import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { WriteFileInput, WriteFileOutput } from "@arthurcode/shared";
import { resolveWithinCwd } from "./cwd";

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
