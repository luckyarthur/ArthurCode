import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { TextAttributes } from "@opentui/core";
import { z } from "zod";
import { client } from "../lib/client";
import { ScreenShell } from "../components/screen-shell";
import { ChatMessage } from "../components/chat-message";
import { ChatTextArea } from "../components/chat-text-area";
import { TokenUsage } from "../components/token-usage";

const chatStateSchema = z.object({ input: z.string() });

export function Chat() {
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const initialInput = parsed.success ? parsed.data.input : "";

  // One session id per chat screen, generated once. The transport sends it as
  // the request body `id`, which the server persists as the Session key.
  const [sessionId] = useState(() => crypto.randomUUID());

  const { messages, sendMessage, status, error, stop } = useChat({
    id: sessionId,
    transport: new DefaultChatTransport({ api: client.chat.$url().toString() }),
  });

  useEffect(() => {
    if (initialInput) void sendMessage({ text: initialInput });
    return () => void stop(); // abort in-flight request on unmount
  }, []);

  const isBusy = status === "submitted" || status === "streaming";

  return (
    <ScreenShell>
      <scrollbox flexGrow={1} stickyScroll stickyStart="bottom">
        {messages.map((message) => (
          <ChatMessage key={message.id} message={message} />
        ))}
        {status === "submitted" && (
          <text attributes={TextAttributes.DIM}>…</text>
        )}
        {error && <text fg="red">error: {error.message}</text>}
      </scrollbox>
      <TokenUsage />
      <ChatTextArea
        placeholder="Reply…"
        disabled={isBusy}
        onSubmit={(text) => void sendMessage({ text })}
      />
    </ScreenShell>
  );
}
