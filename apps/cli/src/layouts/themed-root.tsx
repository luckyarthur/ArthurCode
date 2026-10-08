import type { ReactNode } from "react";
import { useTheme } from "../lib/theme";

// The painted root every screen renders inside: fills the terminal with the
// theme's background, so the app looks the same whatever the terminal's own
// colours. Its own component because it reads useTheme(), so it has to sit
// *inside* ThemeProvider — RootLayout composes the providers, then this.
export function ThemedRoot({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <box
      flexDirection="column"
      flexGrow={1}
      width="100%"
      height="100%"
      backgroundColor={theme.background}
    >
      {children}
    </box>
  );
}
