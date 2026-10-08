import { z } from "zod";
import { tool } from "ai";

// How long a command may run before it is killed. The default covers a test
// suite or a build; the model can ask for more, up to the cap.
export const DEFAULT_TIMEOUT_MS = 120_000;
export const MAX_TIMEOUT_MS = 600_000;

// Run a shell command in the working directory. Build mode only (see
// ../../modes.ts): it is the one tool that can change anything, anywhere.
export const bash = tool({
  description:
    "Run a shell command in the working directory and return its exit code, " +
    "stdout, and stderr. Use it to run tests, builds, type checks, linters, and " +
    "git. It is non-interactive: there is no stdin and no terminal, so anything " +
    "that prompts (sudo, ssh passwords, editors, pagers waiting for input) fails " +
    "instead of waiting. Prefer read_file, edit_file, and grep over cat, sed, " +
    "and grep for reading, changing, and searching files.",
  inputSchema: z.object({
    command: z
      .string()
      .min(1)
      .describe("The command to run with `bash -c`, e.g. `bun test` or `git status`."),
    timeout_ms: z
      .number()
      .int()
      .positive()
      .max(MAX_TIMEOUT_MS)
      .optional()
      .describe(
        `Kill the command after this many milliseconds. Defaults to ` +
          `${DEFAULT_TIMEOUT_MS}; at most ${MAX_TIMEOUT_MS}.`,
      ),
  }),
  outputSchema: z.object({
    // null when the command was killed by a signal rather than exiting.
    exitCode: z.number().nullable(),
    stdout: z.string(),
    stderr: z.string(),
    timedOut: z.boolean(),
  }),
});
