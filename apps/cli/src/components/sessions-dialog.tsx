import { useEffect, useState } from "react";
import { matchPath, useLocation, useNavigate } from "react-router";
import { formatDistanceToNowStrict } from "date-fns";
import { client } from "../lib/client";
import { getErrorMessage } from "../lib/http-errors";
import { useDialog } from "./dialog";
import { useToast } from "./toast";
import { SearchDialog, type SearchOption } from "./search-dialog";

// Opened by the /sessions command. Loads saved sessions from the server
// (GET /sessions, most recently active first) and lists them in the
// SearchDialog, each with how long ago it was last used. Selecting one reopens
// it: the chat screen loads its saved history and the conversation carries on
// from there. SearchDialog closes itself on select.
export function SessionsDialog() {
  const navigate = useNavigate();
  const { close } = useDialog();
  const toast = useToast();
  // The session on screen, if any — marked in the list like the current theme
  // or model is in theirs.
  const openId = matchPath("/sessions/:id", useLocation().pathname)?.params.id;
  // null until the list arrives, so "still loading" and "you have none" read
  // differently.
  const [options, setOptions] = useState<SearchOption[] | null>(null);

  useEffect(() => {
    // Set when the dialog closes first, so a late answer can't toast, or close
    // whatever dialog is open by then.
    let ignore = false;

    // An empty list would read as "you have no sessions", so a failure says why
    // and closes instead.
    function fail(reason: string) {
      if (ignore) return;
      toast.error(reason);
      close();
    }

    async function load() {
      try {
        const res = await client.sessions.$get();
        if (ignore) return;
        if (!res.ok) {
          // Typed as the route's 200, but a failure comes from the auth gate,
          // which the RPC types can't see — so read the status as a number.
          const status: number = res.status;
          fail(
            status === 401
              ? "Sign in first — run /login"
              : `Couldn't load sessions: ${await getErrorMessage(res)}`,
          );
          return;
        }
        const { sessions } = await res.json();
        if (ignore) return;
        setOptions(
          sessions.map((session) => ({
            id: session.id,
            label: session.title ?? "Untitled",
            description: formatDistanceToNowStrict(session.updatedAt, {
              addSuffix: true,
            }),
            current: session.id === openId,
          })),
        );
      } catch {
        fail("Couldn't reach the server — is it running?");
      }
    }

    load();
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <SearchDialog
      title="Sessions"
      placeholder="Search sessions…"
      emptyText={options ? "No saved sessions yet." : "Loading sessions…"}
      options={options ?? []}
      onSelect={(option) => navigate(`/sessions/${option.id}`)}
    />
  );
}
