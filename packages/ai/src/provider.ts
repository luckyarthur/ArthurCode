import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { google, type GoogleLanguageModelOptions } from "@ai-sdk/google";
import { openai, type OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { getModel, models, type ModelProvider } from "./models";

// Turning a registry id into a runnable model. This is deliberately a *separate*
// module from ./models: it pulls in every provider SDK, and the CLI imports the
// registry (for the model picker and the footer label) but must never drag those
// SDKs into the TUI. So metadata lives in ./models (SDK-free, safe anywhere) and
// construction lives here, behind the "@arthurcode/ai/provider" subpath that only
// the server imports.
//
// API keys are NEVER hardcoded — each @ai-sdk/<provider> SDK reads its own key
// from the environment (ANTHROPIC_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY,
// OPENAI_API_KEY). `providerOptions` is per-provider request config (here,
// extended thinking / reasoning) passed straight through to the agent; each block
// is typed with the provider's own options type via `satisfies`, so a typo is a
// compile error.
const providers = {
  anthropic: {
    model: (id: string) => anthropic(id),
    providerOptions: {
      anthropic: {
        thinking: { type: "enabled", budgetTokens: 2000 },
      } satisfies AnthropicLanguageModelOptions,
    },
  },
  google: {
    model: (id: string) => google(id),
    providerOptions: {
      google: {
        thinkingConfig: { thinkingBudget: 2048, includeThoughts: true },
      } satisfies GoogleLanguageModelOptions,
    },
  },
  openai: {
    model: (id: string) => openai(id),
    providerOptions: {
      openai: {
        reasoningSummary: "auto",
      } satisfies OpenAILanguageModelResponsesOptions,
    },
  },
} satisfies Record<
  ModelProvider,
  { model: (id: string) => LanguageModel; providerOptions: unknown }
>;

export interface ResolvedModel {
  model: LanguageModel;
  providerOptions: unknown;
}

// Resolve a registry model id into a ready-to-use model plus its provider
// options. The registry entry names the provider, so a caller only needs the id —
// which is what lets a user-chosen model be a single argument end to end.
// Unknown ids throw with the list of valid ones (the server also rejects them at
// request validation, so this is the backstop, not the primary guard).
export function resolveModel(modelId: string): ResolvedModel {
  const info = getModel(modelId);
  if (!info) {
    throw new Error(
      `Unknown model "${modelId}". Available models: ${models.map((m) => m.id).join(", ")}.`,
    );
  }
  const provider = providers[info.provider];
  return {
    model: provider.model(info.id),
    providerOptions: provider.providerOptions,
  };
}
