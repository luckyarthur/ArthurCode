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
      // Static file tools only — narrow away the dynamic-tool case first (per the
      // AI SDK's client-tool guidance) so toolName/input are typed.
      if (toolCall.dynamic) return;
      const { toolName, toolCallId } = toolCall;
      try {
        const output = await executeTool(toolName, toolCall.input);
        // addToolOutput is typed per tool (its `tool` is correlated with its
        // `output`), but executeTool dispatches by a runtime tool name and TS
        // can't correlate a *union* tool name with its output (correlated unions,
        // microsoft/TypeScript#30581). executeTool guarantees the output matches
        // toolName at runtime, so assert the argument shape once here; rendering
        // stays fully typed via AgentUIMessage everywhere else.
        chat.addToolOutput({
          tool: toolName,
          toolCallId,
          output,
        } as Parameters<typeof chat.addToolOutput>[0]);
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
