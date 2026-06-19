import { useNavigate } from "react-router";
import { SearchDialog } from "./search-dialog";

// Opened by the /sessions command. Built on the reusable SearchDialog: a search
// bar over a scrollable list of sessions. The server only mints sessions
// (POST /sessions) with no list endpoint yet, so `options` is empty for now —
// once a GET /sessions exists, map its rows to { id, label, description } here
// and the search + selection already work.
export function SessionsDialog() {
  const navigate = useNavigate();
  return (
    <SearchDialog
      title="Sessions"
      placeholder="Search sessions…"
      emptyText="No saved sessions yet."
      options={[]}
      onSelect={(option) => navigate(`/sessions/${option.id}`)}
    />
  );
}
