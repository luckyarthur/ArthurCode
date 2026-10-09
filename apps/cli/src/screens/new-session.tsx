import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { sessionTitle } from "@arthurcode/shared";
import { client } from "../lib/client";
import { turnConfigSchema, useChatConfig, type TurnConfig } from "../lib/chat-config";
import { LAUNCH_DIR } from "../lib/session-directory";
import { getErrorMessage } from "../lib/http-errors";
import { SessionShell } from "../components/session-shell";
import { ErrorMessage, UserMessage } from "../components/messages";

// /sessions/new — the optimistic landing pad between Home and a real session.
//
// A session id comes from the server (POST /sessions writes the row), and that
// round trip can take a second or two. Waiting for it on Home would freeze the
// prompt with the user's text still in it; instead Home navigates here at once,
// carrying the message in router state. This screen shows that message and a
// spinner in the same shell the session will use, creates the session in the
// background, then *replaces* itself with /sessions/:id — passing the message
// on, so the chat screen sends it as the first turn. Replace, not push: there's
// nothing to come back to here.

// Router state is untyped (`any`), so validate it rather than cast it. `turn`
// is the model and mode the message was sent under (see TurnConfig).
const newSessionStateSchema = z.object({
  message: z.string().min(1),
  turn: turnConfigSchema,
});

export function NewSession() {
  const location = useLocation();
  const navigate = useNavigate();
  const parsed = newSessionStateSchema.safeParse(location.state);

  // Reached without a message (nothing to send) — go back to Home, replacing
  // this entry so it can't be navigated back to.
  useEffect(() => {
    if (!parsed.success) navigate("/", { replace: true });
  }, [parsed.success, navigate]);
  if (!parsed.success) return null;

  // Keyed by the history entry: a retry navigates here again with a new
  // message, which remounts this and starts a fresh attempt.
  return (
    <CreateSession
      key={location.key}
      message={parsed.data.message}
      turn={parsed.data.turn}
    />
  );
}

function CreateSession({
  message,
  turn,
}: {
  message: string;
  turn: TurnConfig;
}) {
  const navigate = useNavigate();
  const { snapshot } = useChatConfig();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Set on unmount (the user ran /new, or quit), so a reply that lands late
    // can't navigate away from wherever they went.
    let cancelled = false;

    async function create() {
      try {
        // The title is what /sessions lists it by; cwd records which project
        // directory the session's agent works in — the only one it can carry
        // on in (lib/session-directory).
        const res = await client.sessions.$post({
          json: { title: sessionTitle(message), cwd: LAUNCH_DIR },
        });
        if (cancelled) return;
        if (!res.ok) {
          // Typed as the route's declared 201, but a failure here comes from the
          // auth gate or the validator, which the RPC types can't see — so read
          // the status as a plain number.
          const status: number = res.status;
          const reason =
            status === 401
              ? "Sign in first — run /login, then send your message again."
              : `Couldn't start a session: ${await getErrorMessage(res)}`;
          if (!cancelled) setError(reason);
          return;
        }
        const { id } = await res.json();
        if (!cancelled) {
          navigate(`/sessions/${id}`, {
            replace: true,
            state: { message, turn },
          });
        }
      } catch {
        // fetch rejects when the server is down, rather than returning a non-ok
        // response — catch it so an outage is a message, not a crash.
        if (!cancelled) setError("Couldn't reach the server — is it running?");
      }
    }

    create();
    return () => {
      cancelled = true;
    };
  }, []);

  // While creating: spinner on, input off. On failure the input comes back, so
  // the user can send again (a fresh attempt) or run a command like /new.
  return (
    <SessionShell
      loading={!error}
      inputDisabled={!error}
      placeholder={error ? "Send again…" : undefined}
      onSubmit={(text) => {
        navigate("/sessions/new", {
          replace: true,
          state: { message: text, turn: snapshot() },
        });
      }}
    >
      <UserMessage message={message} modeId={turn.modeId} />
      {error && <ErrorMessage message={error} />}
    </SessionShell>
  );
}
