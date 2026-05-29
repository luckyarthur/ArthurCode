import { useLocation } from "react-router";

export function Chat() {
  const { input } = (useLocation().state as { input?: string } | null) ?? {};

  return (
    <box padding={1} flexDirection="column" gap={1}>
      <text>to-do chat streaming</text>
      <text>{input ?? ""}</text>
    </box>
  );
}
