import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { z } from "zod";
import { isTextUIPart, safeValidateUIMessages, type UIMessage } from "ai";
import { useChatAgent } from "@arthurcode/ai/react";
import { readMessageMetadata } from "@arthurcode/ai/metadata";
import { hasContent } from "@arthurcode/ai/history";
import { useChatConfig } from "../lib/chat-config";
import { isOutOfCreditsError } from "../lib/billing";
import { useToast } from "../components/toast";
import { client } from "../lib/client";
import { getErrorMessage } from "../lib/http-errors";
import {
  displayDirectory,
  LAUNCH_DIR,
  projectName,
  sessionPlace,
} from "../lib/session-directory";
import { SessionShell } from "../components/session-shell";
import {
  BotMessage,
  ErrorMessage,
  UserMessage,
} from "../components/messages";
import { getAccessToken } from "../lib/auth";
import { useTheme } from "../lib/theme";

// The first message, handed over by /sessions/new once it has created the
// session. Absent when the session was reopened from /sessions instead.
const chatStateSchema = z.object({ message: z.string() });

// A user message's text. They only ever carry text parts, but read them as
// parts rather than assuming the shape.
function textOf(message: UIMessage): string {
  return message.parts
    .filter(isTextUIPart)
    .map((part) => part.text)
    .join("");
}

export function Chat() {
  // The session id is the /sessions/:id route param, minted by the server when
  // Home created the session. The route guarantees it at runtime; the guard
  // keeps the types honest and fails loudly if the route table ever drifts.
  const { id } = useParams();
  const theme = useTheme();
  if (!id) return <text fg={theme.danger}>error: missing session id</text>;
  // Keyed by id so switching sessions (from /sessions while one is open) mounts
  // a fresh chat — new transport, new history load — rather than reusing this
  // one's state under a different id.
  return <SessionChat key={id} sessionId={id} />;
}

function SessionChat({ sessionId }: { sessionId: string }) {
  const parsed = chatStateSchema.safeParse(useLocation().state);
  const initialInput = parsed.success ? parsed.data.message : "";
  // Read through refs for the transport, which must not capture a stale value;
  // SessionShell reads the reactive values for the footer itself.
  const { getModelId, getModeId } = useChatConfig();
  const toast = useToast();
  const navigate = useNavigate();

  // The chat hook — transport wiring plus the client-side tool loop — lives in
  // @arthurcode/ai. We only inject this session's id and its message endpoint;
  // the api URL is derived from the typed client so the base URL stays in one
  // place.
  const { messages, setMessages, sendMessage, status, error, stop } = useChatAgent({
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
        toast.error("Not enough credits — run /upgrade");
      }
    },
  });

  // A session opened from Home arrives with the first prompt in router state and
  // has no history. One reopened from /sessions arrives with neither, so load
  // what was saved — every message, reasoning step, and tool call — before
  // taking input, or a reply sent mid-load would be overwritten by the history.
  const [historyLoaded, setHistoryLoaded] = useState(Boolean(initialInput));

  // The directory a reopened session started in, when that isn't this one. Its
  // tools would run here instead — against a project its history knows nothing
  // about — so it opens read-only: the history shows, messages aren't sent,
  // commands still run. Set from the cwd the history load returns, so it holds
  // however /sessions/:id was reached. A new session (initialInput) was just
  // created here; one with no recorded cwd is unknown, not held back.
  const [elsewhere, setElsewhere] = useState<string | null>(null);

  // A session that can't be opened — gone, someone else's, unreadable, or the
  // server is down — leaves a dead screen that would only fail again on send.
  // Say why and go back to Home, replacing this entry.
  function abandon(reason: string) {
    toast.error(reason);
    navigate("/", { replace: true });
  }

  async function loadHistory() {
    try {
      const res = await client.sessions[":id"].messages.$get({
        param: { id: sessionId },
      });
      if (!res.ok) {
        abandon(
          res.status === 404
            ? "That session doesn't exist"
            : `Couldn't load this session: ${await getErrorMessage(res)}`,
        );
        return;
      }
      const body = await res.json();
      // Older versions saved a reply even when its turn failed before producing
      // anything, as a message with no parts — which fails validation and would
      // make the whole session unopenable. It has nothing to show; skip it.
      const stored = body.messages.filter(
        (message) => Array.isArray(message.parts) && message.parts.length > 0,
      );
      // Stored parts are opaque JSON to the server; validate them as UIMessages
      // here rather than casting, so a malformed row fails loudly, not at render.
      const result = await safeValidateUIMessages({ messages: stored });
      if (!result.success) {
        abandon("This session's history couldn't be read");
        return;
      }
      if (body.cwd && sessionPlace(body.cwd) === "elsewhere") {
        setElsewhere(body.cwd);
      }
      setMessages(result.data);
      setHistoryLoaded(true);
    } catch {
      abandon("Couldn't reach the server — is it running?");
    }
  }

  useEffect(() => {
    if (initialInput) sendMessage({ text: initialInput });
    else loadHistory();
    return () => {
      stop(); // abort in-flight request on unmount
    };
  }, []);

  const isBusy = status === "submitted" || status === "streaming";

  // Stop the reply in flight. Aborting the request closes the connection; the
  // server cancels the model call and saves what had arrived, marked
  // interrupted — or nothing, if no token had. Mark the live copy the same way,
  // so the transcript now matches the one a reopened session will show.
  async function interrupt() {
    await stop();
    setMessages((current) => {
      const last = current.at(-1);
      // A turn stopped before its reply began leaves the user's message last.
      if (!last || last.role !== "assistant") return current;
      if (!hasContent(last)) return current.slice(0, -1);
      const metadata = { ...readMessageMetadata(last.metadata), interrupted: true };
      return [...current.slice(0, -1), { ...last, metadata }];
    });
  }

  // Sending while a reply streams stops it first — the partial reply stays in
  // the conversation, marked interrupted — then sends, so two turns never
  // stream at once.
  async function submit(text: string) {
    // Read-only (see `elsewhere`): the notice in the transcript says why.
    if (elsewhere) {
      toast.error(`Not sent — this session belongs to ${projectName(elsewhere)}`);
      return;
    }
    if (isBusy) await interrupt();
    sendMessage({ text });
  }

  // The spinner covers both waits: the saved history loading, and a turn in
  // flight (submitted or streaming). The input stays live during a turn, so the
  // next message can be typed — or a command run — while the reply streams.
  const lastId = messages.at(-1)?.id;
  return (
    <SessionShell
      loading={isBusy || !historyLoaded}
      inputDisabled={!historyLoaded}
      placeholder={
        elsewhere ? "Read-only here — /new starts one in this directory" : undefined
      }
      onInterrupt={
        isBusy
          ? () => {
              interrupt();
            }
          : undefined
      }
      onSubmit={(text) => {
        submit(text);
      }}
    >
      {messages.map((message) =>
        message.role === "user" ? (
          <UserMessage key={message.id} message={textOf(message)} />
        ) : (
          <BotMessage
            key={message.id}
            message={message}
            streaming={isBusy && message.id === lastId}
          />
        ),
      )}
      {error && !isOutOfCreditsError(error) && (
        <ErrorMessage message={error.message} />
      )}
      {elsewhere && (
        <ErrorMessage
          message={`This session started in ${displayDirectory(elsewhere)}. Its tools would run here, in ${displayDirectory(LAUNCH_DIR)}, so it's read-only — run arthurcode there to carry it on.`}
        />
      )}
    </SessionShell>
  );
}
