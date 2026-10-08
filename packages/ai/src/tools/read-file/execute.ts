import { executor } from "../executor";
import { MAX_READ_BYTES, resolveWithinCwd } from "../workspace";
import { readFile } from "./definition";

export const executeReadFile = executor(readFile.inputSchema, async (input) => {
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
});
