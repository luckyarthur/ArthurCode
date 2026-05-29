import type { ReactNode } from "react";

interface ChatShellProps {
  children: ReactNode;
  footer: ReactNode;
}

export function ChatShell({ children, footer }: ChatShellProps) {
  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      <box flexGrow={1} flexDirection="column" gap={1}>
        {children}
      </box>
      {footer}
    </box>
  );
}
