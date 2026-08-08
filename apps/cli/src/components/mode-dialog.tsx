import { modes } from "@arthurcode/ai/modes";
import { SearchDialog } from "./search-dialog";
import { useChatConfig } from "../lib/chat-config";

// Opened by the /mode command. Lists the modes from the shared registry and
// switches to the one picked. The option id *is* the mode id, so selection maps
// straight back to setModeId; the description explains what the mode can do,
// which is the whole difference between them.
export function ModeDialog() {
  const { modeId, setModeId } = useChatConfig();

  const options = modes.map((mode) => ({
    id: mode.id,
    label: mode.label,
    description:
      mode.id === modeId ? `${mode.description} · current` : mode.description,
  }));

  return (
    <SearchDialog
      title="Mode"
      placeholder="Search modes…"
      emptyText="No modes"
      options={options}
      initialSelectedId={modeId}
      onSelect={(option) => setModeId(option.id)}
    />
  );
}
