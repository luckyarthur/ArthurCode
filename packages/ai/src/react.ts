import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";
import { executeTool } from "./tools/runtime";

// The chat hook for the coding agent. It owns the transport wiring and the
// client-side tool loop so a host only has to point it at a session's message
// endpoint. The `api` URL is injected (not derived from a typed client) so this
// package never imports an app's RPC client — that would invert the dependency
// (apps/cli → @arthurcode/ai → apps/cli). This module pulls in @ai-sdk/react and,
// transitively, the filesystem executors (./tools/runtime), so it is CLI-only —
// the server never imports "@arthurcode/ai/react".
export function useChatAgent({
  api,
  id,
  headers,
  body,
  onError,
}: {
  api: string;
  id: string;
  // Optional per-request headers (may be async) forwarded to the transport — the
  // CLI passes an `Authorization: Bearer` provider here so the streaming turn is
  // authenticated. Kept as an injected callback so this package never imports an
  // app's auth/config (same reason `api` is injected, not derived from a client).
  headers?: () => Promise<Record<string, string>> | Record<string, string>;
  // Extra fields merged into every request body (the transport sends `messages`
  // itself). The CLI passes the chosen `modelId` here. Injected rather than read
  // from the registry inside this package, so the host stays in charge of which
  // model a turn runs on.
  body?: object;
  // Called when a turn fails. The host decides how to present it — the CLI
  // translates a 402 into a "run /upgrade" toast rather than showing the raw
  // response body.
  onError?: (error: Error) => void;
}) {
  const chat = useChat({
    id,
    transport: new DefaultChatTransport({ api, headers, body }),
    onError,
    // The server declares the file tools but never runs them; each tool call is
    // executed here, on the user's machine, against the launch directory. The
    // guardrail inside executeTool confines every path to that directory, so a
    // rejected path surfaces as an output-error the model can recover from rather
    // than a crash. (`chat.addToolOutput` is referenced before `chat` finishes
    // initializing, but onToolCall only runs later during streaming, by which
    // point it is defined.)
    onToolCall: async ({ toolCall }) => {
      // Static file tools only — narrow away the dynamic-tool case first (per the
      // AI SDK's client-tool guidance) so toolName/input are typed.
      if (toolCall.dynamic) return;
      const { toolName, toolCallId } = toolCall;
      try {
        const output = await executeTool(toolName, toolCall.input);
        chat.addToolOutput({
          tool: toolName,
          toolCallId,
          output,
        });
      } catch (err) {
        chat.addToolOutput({
          tool: toolName,
          toolCallId,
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
  return chat;
}
