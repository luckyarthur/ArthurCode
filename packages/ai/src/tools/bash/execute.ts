import { spawn } from "node:child_process";
import { executor } from "../executor";
import { ROOT } from "../workspace";
import { bash, DEFAULT_TIMEOUT_MS } from "./definition";

// Unlike the file tools, a shell command is NOT confined to the working
// directory: it starts there, but `cd ..`, an absolute path, or `curl` reach
// anywhere this user can. resolveWithinCwd guards paths, and a command is not a
// path. The containment bash does have is mode-level — plan mode never offers
// it — plus the limits below.

// Each stream keeps at most this many characters for the model: the first and
// last halves, with the middle elided. Test runners and builds print their
// summary — and the failure — at the end, so cutting only the tail would drop
// exactly what matters.
const MAX_OUTPUT_CHARS = 30_000;

function capturedOutput() {
  const half = MAX_OUTPUT_CHARS / 2;
  let head = "";
  let tail = "";
  let total = 0;
  return {
    append(chunk: string) {
      total += chunk.length;
      const room = half - head.length;
      const rest = room > 0 ? chunk.slice(room) : chunk;
      if (room > 0) head += chunk.slice(0, room);
      if (rest) tail = (tail + rest).slice(-half);
    },
    text() {
      const omitted = total - head.length - tail.length;
      return omitted > 0
        ? `${head}\n… [${omitted} characters omitted] …\n${tail}`
        : head + tail;
    },
  };
}

// Process groups of commands still running. Each command is detached into its
// own group (below), so it would survive the CLI exiting — a dev server the
// model started would be orphaned. Kill whatever is left on the way out.
const running = new Set<number>();
process.on("exit", () => {
  for (const pid of running) killGroup(pid);
});

function killGroup(pid: number) {
  try {
    process.kill(-pid, "SIGKILL"); // negative pid = the whole process group
  } catch {
    // Already gone.
  }
}

// Kill every command still running — the user stopped the turn. Each call then
// completes as usual (exitCode null), so nothing is left waiting on it.
export function killRunningCommands(): void {
  for (const pid of running) killGroup(pid);
}

export const executeBash = executor(
  bash.inputSchema,
  (input) =>
    new Promise<{
      exitCode: number | null;
      stdout: string;
      stderr: string;
      timedOut: boolean;
    }>((resolve, reject) => {
      // detached: the command gets its own session and process group. That does
      // two things. A timeout can kill everything it started — otherwise a
      // backgrounded child keeps the output pipe open and this never returns.
      // And the command has no controlling terminal, so a password prompt fails
      // at once instead of fighting the TUI for the keyboard.
      const child = spawn("bash", ["-c", input.command], {
        cwd: ROOT,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const pid = child.pid;
      if (pid !== undefined) running.add(pid);

      const stdout = capturedOutput();
      const stderr = capturedOutput();
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => stdout.append(chunk));
      child.stderr.on("data", (chunk: string) => stderr.append(chunk));

      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        if (pid !== undefined) killGroup(pid);
      }, input.timeout_ms ?? DEFAULT_TIMEOUT_MS);

      function settle() {
        clearTimeout(timer);
        if (pid !== undefined) running.delete(pid);
      }

      // Spawn itself failed (no bash on PATH). A non-zero exit is not an error —
      // it resolves below, and the model reads exitCode.
      child.on("error", (error) => {
        settle();
        reject(error);
      });
      child.on("close", (exitCode) => {
        settle();
        resolve({
          exitCode,
          stdout: stdout.text(),
          stderr: stderr.text(),
          timedOut,
        });
      });
    }),
);
