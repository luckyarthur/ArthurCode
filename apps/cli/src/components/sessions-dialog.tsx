import { TextAttributes } from "@opentui/core";
import { Dialog } from "./dialog";

// Opened by the /sessions command. Minimal for now: the server only mints
// sessions (POST /sessions) with no list endpoint yet, so there's nothing to
// enumerate. Once a GET /sessions exists, fetch and render the list in here —
// the command + dialog wiring already works.
export function SessionsDialog() {
  return (
    <Dialog title="Sessions">
      <text attributes={TextAttributes.DIM}>No saved sessions yet.</text>
    </Dialog>
  );
}
