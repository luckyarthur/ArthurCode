import { useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
  type UIMessage,
} from "ai";
import { executeTool, stopRunningTools } from "./tools/runtime";

// The most model calls one turn may make. The tool loop runs here, one request
// per step (the server's agent stops at every tool call, since it can't run
// them), so this is the bound that keeps a model that never settles from
// looping — and charging — forever. Generous, because exploring a codebase
// really does take list, read, read, grep, read, … At the limit the turn just
// stops; sending another message carries on from there.
export const MAX_TURN_STEPS = 50;

// How many model calls a reply has taken: each request adds a step-start part.
function stepsIn(message: UIMessage | undefined): number {
  return message?.parts.filter((part) => part.type === "step-start").length ?? 0;
}

// True when the latest reply stopped at MAX_TURN_STEPS with its tool results in
// hand — the turn would have continued but for the limit.
export function stoppedAtStepLimit(messages: UIMessage[]): boolean {
  return (
    lastAssistantMessageIsCompleteWithToolCalls({ messages }) &&
    stepsIn(messages.at(-1)) >= MAX_TURN_STEPS
  );
}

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
  // itself). The CLI passes the turn's `modelId` and `modeId` here. Injected
  // rather than read from the registry inside this package, so the host stays
  // in charge of which model a turn runs on. A function is called per request.
  body?: object | (() => object);
  // Called when a turn fails. The host decides how to present it — the CLI
  // translates a 402 into a "run /upgrade" toast rather than showing the raw
  // response body.
  onError?: (error: Error) => void;
}) {
  // Tool calls running on this machine right now, counted until each result has
  // been handed over. The chat's status alone has a gap: a result delivered
  // after the stream ended is added while the status reads "ready", just before
  // the next request starts — the turn isn't over, but nothing is streaming.
  const [toolsRunning, setToolsRunning] = useState(0);
  // Set by stop(), cleared by the next sendMessage(). A tool call cut short by
  // stop() still completes, and its result lands in the reply; this keeps that
  // result from sending the turn on.
  const halted = useRef(false);

  // Hand a finished call's result to the chat, then count the call done — after
  // the result is in, by which time the next request (if any) has started, so
  // the host never sees a gap between "tool running" and "streaming". Not
  // awaited by onToolCall: that runs inside the chat's stream processing, and
  // addToolOutput queues behind it, so awaiting it there would deadlock.
  async function deliver(addOutput: () => void | PromiseLike<void>) {
    try {
      await addOutput();
    } finally {
      setToolsRunning((n) => n - 1);
    }
  }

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
      setToolsRunning((n) => n + 1);
      try {
        const output = await executeTool(toolName, toolCall.input);
        deliver(() => chat.addToolOutput({ tool: toolName, toolCallId, output }));
      } catch (err) {
        deliver(() =>
          chat.addToolOutput({
            tool: toolName,
            toolCallId,
            state: "output-error",
            errorText: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    },
    // Once every tool part in the latest assistant message has a result, resend
    // automatically so the model can continue the turn (read → edit → confirm)
    // without a manual sendMessage — until the turn reaches MAX_TURN_STEPS.
    sendAutomaticallyWhen: ({ messages }) =>
      !halted.current &&
      lastAssistantMessageIsCompleteWithToolCalls({ messages }) &&
      stepsIn(messages.at(-1)) < MAX_TURN_STEPS,
  });
  return {
    ...chat,
    // True while a tool call runs here — the turn is still going even though
    // nothing is streaming.
    toolsRunning: toolsRunning > 0,
    // Stop the turn: end the tool loop, kill a running command, and abort the
    // request in flight, if any. The chat takes a moment to wind down after
    // this — a tool call still finishing, the stream unwinding — and may write
    // to the reply until it has; wait for status and toolsRunning to settle
    // before touching the reply or sending again.
    stop: async () => {
      halted.current = true;
      stopRunningTools();
      await chat.stop();
    },
    sendMessage: (...args: Parameters<typeof chat.sendMessage>) => {
      halted.current = false;
      return chat.sendMessage(...args);
    },
  };
}
