import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { client } from "../lib/client";
import { SearchDialog, type SearchOption } from "./search-dialog";

// Opened by the /sessions command. Loads saved sessions from the server
// (GET /sessions) and lists them in the SearchDialog. Selecting one reopens it:
// the chat screen loads its saved history and the conversation carries on from
// there. SearchDialog closes itself on select.
export function SessionsDialog() {
  const navigate = useNavigate();
  const [options, setOptions] = useState<SearchOption[]>([]);

  useEffect(() => {
    async function load() {
      try {
        const res = await client.sessions.$get();
        if (!res.ok) return;
        const { sessions } = await res.json();
        setOptions(
          sessions.map((session) => ({
            id: session.id,
            label: session.title ?? "Untitled",
            description: new Date(session.createdAt).toLocaleString(),
          })),
        );
      } catch {
        // Server unreachable — leave the list empty (shows emptyText).
      }
    }
    load();
  }, []);

  return (
    <SearchDialog
      title="Sessions"
      placeholder="Search sessions…"
      emptyText="No saved sessions yet."
      options={options}
      onSelect={(option) => navigate(`/sessions/${option.id}`)}
    />
  );
}
