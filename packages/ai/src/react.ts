import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";
import { executeTool } from "./tools/runtime";
import type { AgentUIMessage } from "./agent";

// The chat hook for the coding agent. It owns the transport wiring and the
// client-side tool loop so a host only has to point it at a session's message
// endpoint. The `api` URL is injected (not derived from a typed client) so this
// package never imports an app's RPC client — that would invert the dependency
// (apps/cli → @arthurcode/ai → apps/cli). This module pulls in @ai-sdk/react and,
// transitively, the filesystem executors (./tools/runtime), so it is CLI-only —
// the server never imports "@arthurcode/ai/react".
export function useChatAgent({ api, id }: { api: string; id: string }) {
  const chat = useChat<AgentUIMessage>({
    id,
    transport: new DefaultChatTransport({ api }),
    // The server declares the file tools but never runs them; each tool call is
    // executed here, on the user's machine, against the launch directory. The
    // guardrail inside executeTool confines every path to that directory, so a
    // rejected path surfaces as an output-error the model can recover from rather
    // than a crash. (`chat.addToolOutput` is referenced before `chat` finishes
    // initializing, but onToolCall only runs later during streaming, by which
    // point it is defined.)
    onToolCall: async ({ toolCall }) => {
      // executeTool dispatches by string name and returns `unknown`, so the
      // per-tool name/output correspondence that the typed addToolOutput wants is
      // erased at this dynamic boundary (the executor *does* return each tool's
      // declared shape — TS just can't follow it through the dispatch). Report
      // through a loosened view of addToolOutput here; message rendering stays
      // fully typed via AgentUIMessage everywhere else.
      const report = chat.addToolOutput as unknown as (arg: {
        tool: string;
        toolCallId: string;
        output?: unknown;
        state?: "output-available" | "output-error";
        errorText?: string;
      }) => void;
      try {
        const output = await executeTool(toolCall.toolName, toolCall.input);
        report({
          tool: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          output,
        });
      } catch (err) {
        report({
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
  return chat;
}
