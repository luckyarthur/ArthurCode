// The product name in its two halves, so the logo can colour them separately —
// two tones read as a wordmark, one reads as generic ASCII art.
export const APP_NAME_PARTS = ["Arthur", "Code"] as const;

export const APP_NAME = APP_NAME_PARTS.join("");

// The longest a session title gets, in characters.
export const SESSION_TITLE_MAX_LENGTH = 100;

// A session's title, from the message that started it: the first non-empty
// line, trimmed, cut to SESSION_TITLE_MAX_LENGTH. Shared so the CLI and the
// server agree on it — the CLI sends it, the server applies it again rather than
// trusting the client. Counted in code points (Array.from), not UTF-16 units, so
// the cut can never split an emoji or other astral character into an invalid
// half that Postgres would reject.
export function sessionTitle(message: string): string {
  const firstLine =
    message
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  const chars = Array.from(firstLine);
  return chars.length > SESSION_TITLE_MAX_LENGTH
    ? `${chars.slice(0, SESSION_TITLE_MAX_LENGTH - 1).join("")}…`
    : firstLine;
}
