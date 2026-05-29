import type { ReactNode } from "react";

export function ScreenShell({ children }: { children: ReactNode }) {
  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      {children}
    </box>
  );
}
