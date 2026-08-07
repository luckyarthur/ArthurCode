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
  // What one turn on this model costs the user, in credits. A credit is worth
  // $0.02 (a $20 purchase grants 1000), so these are set at roughly 2x the
  // provider's cost for a reference turn — see the table below.
  credits: number;
}

// Credit costs are derived from list API pricing (per 1M tokens) against a
// reference coding turn of ~20k input / ~2k output summed across the tool loop.
// Input dominates because history and file contents are resent on every step.
//
//   model             $/1M in   $/1M out   cost/turn   credits   margin
//   claude-opus-4-8      5.00      25.00     $0.150       15      50%
//   claude-sonnet-5      3.00      15.00     $0.090        9      50%
//   gpt-5.2              1.75      14.00     $0.063        6      48%
//   claude-haiku-4-5     1.00       5.00     $0.030        3      50%
//   gemini-2.5-flash     0.30       2.50     $0.011        1      45%
//
// Sonnet 5 is priced at its standard $3/$15 rather than the $2/$10 introductory
// rate, which expires 2026-08-31 — costing at the intro rate would silently
// halve the margin the day it lapses. Revisit these when list prices move.
export const models = [
  {
    id: "claude-opus-4-8",
    provider: "anthropic",
    label: "Claude Opus 4.8",
    credits: 15,
  },
  {
    id: "claude-sonnet-5",
    provider: "anthropic",
    label: "Claude Sonnet 5",
    credits: 9,
  },
  {
    id: "claude-haiku-4-5",
    provider: "anthropic",
    label: "Claude Haiku 4.5",
    credits: 3,
  },
  {
    id: "gemini-2.5-flash",
    provider: "google",
    label: "Gemini 2.5 Flash",
    credits: 1,
  },
  { id: "gpt-5.2", provider: "openai", label: "GPT-5.2", credits: 6 },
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

// What one turn on `modelId` costs in credits. Unknown ids fall back to the
// default model's cost — callers that reach here with an unregistered id have
// already failed validation, so this is a safe floor rather than a free turn.
export function getModelCredits(modelId: string): number {
  return (getModel(modelId) ?? getModel(DEFAULT_MODEL_ID))?.credits ?? 1;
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
