import { useEffect } from "react";
import { useLocation } from "react-router";
import { useCompletion } from "@ai-sdk/react";
import { z } from "zod";
import { client } from "../lib/client";

const chatStateSchema = z.object({ input: z.string() });

export function Chat() {
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const prompt = parsed.success ? parsed.data.input : "";

  const { completion, complete, isLoading, error, stop } = useCompletion({
    api: client.generate.$url().toString(),
    streamProtocol: "text",
  });

  useEffect(() => {
    if (prompt) void complete(prompt);
    return () => stop(); // abort in-flight request on unmount
  }, []);

  return (
    <box padding={1} flexDirection="column" gap={1}>
      <text>{`> ${prompt}`}</text>
      <text>{completion || (isLoading ? "…" : "")}</text>
      {error && <text fg="red">error: {error.message}</text>}
    </box>
  );
}
