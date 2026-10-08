import type { ReactNode } from "react";
import { useTheme } from "../lib/theme";

// The full-screen frame every screen renders inside. It paints the theme's
// background, so the app looks the same whatever the terminal's own colours.
export function ScreenShell({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return (
    <box
      flexDirection="column"
      width="100%"
      height="100%"
      padding={1}
      gap={1}
      backgroundColor={theme.background}
    >
      {children}
    </box>
  );
}
