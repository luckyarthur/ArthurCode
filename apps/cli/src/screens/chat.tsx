import { useLocation } from "react-router";
import { z } from "zod";

const chatStateSchema = z.object({ input: z.string() });

export function Chat() {
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const input = parsed.success ? parsed.data.input : "";

  return (
    <box padding={1} flexDirection="column" gap={1}>
      <text>to-do chat streaming</text>
      <text>{input}</text>
    </box>
  );
}
