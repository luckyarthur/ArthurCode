// A flat catalog of the models the coding-agent TUI can offer. This is metadata
// only — id, provider, and a display label — deliberately holding no provider
// SDKs or API keys, so @arthurcode/ai stays SDK-free (the server's models.ts
// still instantiates the real LanguageModel). Nothing consumes this yet; it's
// the source list a future model picker will read. Add a model by appending one
// entry — `id` must be the provider-native model id the server will pass to
// anthropic(...) / google(...) when selection is wired up.

export type ModelProvider = "anthropic" | "google" | "openai";

export interface ModelInfo {
  // Provider-native model id (e.g. "claude-haiku-4-5", "gemini-2.5-flash").
  id: string;
  provider: ModelProvider;
  // Human-friendly name for the picker.
  label: string;
}

export const models = [
  { id: "claude-opus-4-8", provider: "anthropic", label: "Claude Opus 4.8" },
  { id: "claude-sonnet-5", provider: "anthropic", label: "Claude Sonnet 5" },
  { id: "claude-haiku-4-5", provider: "anthropic", label: "Claude Haiku 4.5" },
  { id: "gemini-2.5-flash", provider: "google", label: "Gemini 2.5 Flash" },
  { id: "gpt-5.2", provider: "openai", label: "GPT-5.2" },
] as const satisfies readonly ModelInfo[];

// A type-safe union of the registered ids, derived from the list so it can never
// drift from what's actually registered.
export type ModelId = (typeof models)[number]["id"];

// The suggested default (one-line to change). Anthropic, matching the app's
// current hardcoded provider.
export const DEFAULT_MODEL_ID: ModelId = "claude-haiku-4-5";

// Look up a model by id, or undefined when unknown.
export function getModel(id: string): ModelInfo | undefined {
  return models.find((model) => model.id === id);
}

// Display name per provider, so UIs never hardcode "Anthropic"/"Google" strings.
const PROVIDER_LABELS: Record<ModelProvider, string> = {
  anthropic: "Anthropic",
  google: "Google",
  openai: "OpenAI",
};

// The provider's display label for a model id, or undefined when the id isn't
// registered. Lets a UI show "Claude Haiku 4.5 · Anthropic" without knowing which
// providers exist — adding one only touches this file.
export function getCodingAgentProviderLabel(
  modelId: string,
): string | undefined {
  const info = getModel(modelId);
  return info && PROVIDER_LABELS[info.provider];
}
