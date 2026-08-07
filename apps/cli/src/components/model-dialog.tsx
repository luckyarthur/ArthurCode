import { models, getCodingAgentProviderLabel } from "@arthurcode/ai/models";
import { SearchDialog } from "./search-dialog";
import { useChatConfig } from "../lib/chat-config";

// Opened by the /model command. Lists every model in the shared registry
// (@arthurcode/ai/models) and switches to the one picked — SearchDialog closes
// itself on select. The option id *is* the model id, so selection maps straight
// back to setModelId; the provider label comes from the registry helper rather
// than hardcoded strings.
export function ModelDialog() {
  const { modelId, setModelId } = useChatConfig();

  const options = models.map((model) => ({
    id: model.id,
    label: model.label,
    description:
      model.id === modelId
        ? `${getCodingAgentProviderLabel(model.id)} · current`
        : getCodingAgentProviderLabel(model.id),
  }));

  return (
    <SearchDialog
      title="Model"
      placeholder="Search models…"
      emptyText="No models"
      options={options}
      initialSelectedId={modelId}
      onSelect={(option) => setModelId(option.id)}
    />
  );
}
