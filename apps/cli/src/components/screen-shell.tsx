import type { ReactNode } from "react";

// The padded full-height column every screen lays out in. The background is
// painted once, above it, by ThemedRoot (layouts/themed-root.tsx).
export function ScreenShell({ children }: { children: ReactNode }) {
  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      {children}
    </box>
  );
}
