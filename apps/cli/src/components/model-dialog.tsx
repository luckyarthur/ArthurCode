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

  // "Anthropic · 9 credits" — what the provider is and what a turn costs, so the
  // price is visible at the moment of choosing rather than after the fact.
  const options = models.map((model) => {
    const cost = `${model.credits} credit${model.credits === 1 ? "" : "s"}`;
    const base = `${getCodingAgentProviderLabel(model.id)} · ${cost}`;
    return {
      id: model.id,
      label: model.label,
      description: model.id === modelId ? `${base} · current` : base,
    };
  });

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
