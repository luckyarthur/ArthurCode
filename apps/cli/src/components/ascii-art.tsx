import { APP_NAME_PARTS } from "@arthurcode/shared";
import { useTheme } from "../lib/theme";

// The home-screen wordmark: the product name in OpenTUI's built-in ASCII font,
// split into two <ascii-font>s so each half takes its own colour — the first
// muted, the second in the default foreground. The `tiny` font because the
// terminal is a constrained canvas; larger ones eat the vertical space the
// prompt needs.
export function AsciiArt() {
  const theme = useTheme();
  const [first, second] = APP_NAME_PARTS;
  return (
    <box flexDirection="row" alignItems="center" justifyContent="center" gap={1}>
      <ascii-font font="tiny" text={first} color={theme.muted} />
      <ascii-font font="tiny" text={second} />
    </box>
  );
}
