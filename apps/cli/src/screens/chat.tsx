import { useEffect, useRef } from "react";
import { useLocation } from "react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { TextAttributes, type TextareaRenderable } from "@opentui/core";
import { z } from "zod";
import { client } from "../lib/client";

const chatStateSchema = z.object({ input: z.string() });

export function Chat() {
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const initialInput = parsed.success ? parsed.data.input : "";

  const inputRef = useRef<TextareaRenderable>(null);

  const { messages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: client.chat.$url().toString() }),
  });

  useEffect(() => {
    if (initialInput) void sendMessage({ text: initialInput });
    return () => void stop(); // abort in-flight request on unmount
  }, []);

  const isBusy = status === "submitted" || status === "streaming";

  const handleSubmit = () => {
    const text = inputRef.current?.plainText.trim();
    if (!text || isBusy) return;
    void sendMessage({ text });
    inputRef.current?.clear();
  };

  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      <box flexGrow={1} flexDirection="column" gap={1}>
        {messages.map((message) => (
          <box key={message.id} flexDirection="column">
            <text fg={message.role === "user" ? "cyan" : "green"}>
              {message.role === "user" ? "you" : "assistant"}
            </text>
            <text>
              {message.parts
                .map((part) => (part.type === "text" ? part.text : ""))
                .join("")}
            </text>
          </box>
        ))}
        {status === "submitted" && <text attributes={TextAttributes.DIM}>…</text>}
        {error && <text fg="red">error: {error.message}</text>}
      </box>

      <box
        border
        borderStyle="rounded"
        flexDirection="row"
        paddingLeft={1}
        paddingRight={1}
        gap={1}
      >
        <text>{">"}</text>
        <textarea
          ref={inputRef}
          placeholder="Reply…"
          height={3}
          flexGrow={1}
          focused
          onSubmit={handleSubmit}
          keyBindings={[
            { name: "return", action: "submit" },
            { name: "kpenter", action: "submit" },
            { name: "linefeed", action: "submit" },
            { name: "return", shift: true, action: "newline" },
            { name: "kpenter", shift: true, action: "newline" },
            { name: "linefeed", shift: true, action: "newline" },
          ]}
        />
      </box>
      <text attributes={TextAttributes.DIM}>
        enter to submit · shift+enter for newline · ctrl+c to exit
      </text>
    </box>
  );
}
