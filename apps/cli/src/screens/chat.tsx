import { useEffect } from "react";
import { useLocation, useParams } from "react-router";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";
import { TextAttributes } from "@opentui/core";
import { z } from "zod";
import { client } from "../lib/client";
import { executeTool } from "@arthurcode/agent-tools/runtime";
import { ScreenShell } from "../components/screen-shell";
import { ChatMessage } from "../components/chat-message";
import { ChatTextArea } from "../components/chat-text-area";
import { TokenUsage } from "../components/token-usage";

const chatStateSchema = z.object({ input: z.string() });

export function Chat() {
  // The session id is the /sessions/:id route param, minted by the server when
  // Home created the session. The route guarantees it at runtime; the guard
  // keeps the types honest and fails loudly if the route table ever drifts.
  const { id } = useParams();
  if (!id) return <text fg="red">error: missing session id</text>;
  return <SessionChat sessionId={id} />;
}

function SessionChat({ sessionId }: { sessionId: string }) {
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const initialInput = parsed.success ? parsed.data.input : "";

  const { messages, sendMessage, status, error, stop, addToolOutput } = useChat({
    id: sessionId,
    // Point the transport at this session's own message endpoint. Deriving the
    // URL from the typed client keeps the base URL in one place and stamps the
    // path param without hand-built strings.
    transport: new DefaultChatTransport({
      api: client.sessions[":id"].messages
        .$url({ param: { id: sessionId } })
        .toString(),
    }),
    // The server declares the file tools but never runs them; each tool call is
    // executed here, on the user's machine, against the launch directory. The
    // guardrail inside executeTool confines every path to that directory, so a
    // rejected path surfaces as an output-error the model can recover from
    // rather than a crash. (`addToolOutput` is referenced before its
    // destructured binding initializes, but onToolCall only runs later during
    // streaming, by which point it's defined.)
    onToolCall: async ({ toolCall }) => {
      try {
        const output = await executeTool(toolCall.toolName, toolCall.input);
        addToolOutput({
          tool: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          output,
        });
      } catch (err) {
        addToolOutput({
          tool: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          state: "output-error",
          errorText: err instanceof Error ? err.message : String(err),
        });
      }
    },
    // Once every tool part in the latest assistant message has a result, resend
    // automatically so the model can continue the turn (read → edit → confirm)
    // without a manual sendMessage.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });

  useEffect(() => {
    if (initialInput) sendMessage({ text: initialInput });
    return () => {
      stop(); // abort in-flight request on unmount
    };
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
        onSubmit={(text) => sendMessage({ text })}
      />
    </ScreenShell>
  );
}
