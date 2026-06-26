import type { CommandContext } from "../lib/commands";
import { SearchDialog } from "./search-dialog";

// Opened by the /sessions command. Built on the reusable SearchDialog.
//
// It takes the command context as a prop rather than calling hooks like
// useNavigate: a dialog is mounted through DialogProvider's overlay, which isn't
// guaranteed to sit inside the router/renderer providers, so those hooks can
// throw. The opener passes `ctx` in, giving the dialog the entire app API. See
// the "Dialogs" rule in AGENTS.md.
//
// Options are empty until a GET /sessions endpoint exists — once it does, map
// its rows to { id, label, description } here and search + selection just work.
export function SessionsDialog({ ctx }: { ctx: CommandContext }) {
  return (
    <SearchDialog
      title="Sessions"
      placeholder="Search sessions…"
      emptyText="No saved sessions yet."
      options={[]}
      onSelect={(option) => ctx.navigate(`/sessions/${option.id}`)}
    />
  );
}
