import { useEffect } from "react";
import { useLocation, useParams } from "react-router";
import { TextAttributes } from "@opentui/core";
import { z } from "zod";
import { useChatAgent } from "@arthurcode/ai/react";
import { useChatConfig } from "../lib/chat-config";
import { isOutOfCreditsError } from "../lib/billing";
import { useToast } from "../components/toast";
import { client } from "../lib/client";
import { ScreenShell } from "../components/screen-shell";
import { ChatMessage } from "../components/chat-message";
import { ChatTextArea } from "../components/chat-text-area";
import { TokenUsage } from "../components/token-usage";
import { useRunCommand } from "../lib/commands";
import { getAccessToken } from "../lib/auth";
import { useTheme } from "../lib/theme";

const chatStateSchema = z.object({ input: z.string() });

export function Chat() {
  // The session id is the /sessions/:id route param, minted by the server when
  // Home created the session. The route guarantees it at runtime; the guard
  // keeps the types honest and fails loudly if the route table ever drifts.
  const { id } = useParams();
  const theme = useTheme();
  if (!id) return <text fg={theme.danger}>error: missing session id</text>;
  return <SessionChat sessionId={id} />;
}

function SessionChat({ sessionId }: { sessionId: string }) {
  const theme = useTheme();
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const initialInput = parsed.success ? parsed.data.input : "";
  // `modelId` for display (re-renders the footer when /model switches it);
  // `getModelId` for the transport, which must not capture a stale value.
  const { modelId, modeId, getModelId, getModeId } = useChatConfig();
  const toast = useToast();

  // The chat hook — transport wiring plus the client-side tool loop — lives in
  // @arthurcode/ai. We only inject this session's id and its message endpoint;
  // the api URL is derived from the typed client so the base URL stays in one
  // place.
  const { messages, sendMessage, status, error, stop } = useChatAgent({
    id: sessionId,
    api: client.sessions[":id"].messages
      .$url({ param: { id: sessionId } })
      .toString(),
    // The streaming turn goes through the raw transport (not the RPC client), so
    // attach the bearer here too. getAccessToken refreshes an expired token
    // before the request, keeping the authenticated stream in sync with the API.
    headers: async (): Promise<Record<string, string>> => {
      const token = await getAccessToken();
      return token ? { Authorization: `Bearer ${token}` } : {};
    },
    // Which model the turn runs on, merged into every request body. A function,
    // not an object: the transport is built once per session, so a captured
    // value would freeze at mount. getModelId() reads a ref, so switching model
    // mid-session (via /model) takes effect on the very next submit.
    body: () => ({ modelId: getModelId(), modeId: getModeId() }),
    // A credit-gated turn fails with 402 and a JSON body the transport surfaces
    // as the error message. Translate that into an actionable toast instead of
    // letting a raw payload reach the transcript; anything else falls through to
    // the inline error line below.
    onError: (err) => {
      if (isOutOfCreditsError(err)) {
        toast.error("Out of credits — run /upgrade");
      }
    },
  });

  const runCommand = useRunCommand();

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
        {error && !isOutOfCreditsError(error) && (
          <text fg={theme.danger}>error: {error.message}</text>
        )}
      </scrollbox>
      <TokenUsage />
      <ChatTextArea
        placeholder="Reply…"
        disabled={isBusy}
        modelId={modelId}
        modeId={modeId}
        onSubmit={(text) => sendMessage({ text })}
        onCommand={runCommand}
      />
    </ScreenShell>
  );
}
