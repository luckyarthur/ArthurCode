import {
  creditRatePer1k,
  getCodingAgentProviderLabel,
  models,
} from "@arthurcode/ai/models";
import { SearchDialog } from "./search-dialog";
import { useChatConfig } from "../lib/chat-config";

// Opened by the /model command. Lists every model in the shared registry
// (@arthurcode/ai/models) and switches to the one picked — SearchDialog closes
// itself on select. The option id *is* the model id, so selection maps straight
// back to setModelId; the provider label comes from the registry helper rather
// than hardcoded strings.
export function ModelDialog() {
  const { modelId, setModelId } = useChatConfig();

  // "Anthropic · 0.3 / 1.5 credits per 1k in/out" — who serves it and what it
  // charges. Requests are billed by tokens used, so the rate is the price;
  // showing it at the moment of choosing makes the trade visible. Kept short:
  // with "· current" appended, a longer line wraps and squeezes the label.
  const options = models.map((model) => {
    const rate = creditRatePer1k(model.id);
    const cost = `${rate.input} / ${rate.output} credits per 1k in/out`;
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
