import { google, type GoogleLanguageModelOptions } from '@ai-sdk/google'
import { anthropic, type AnthropicLanguageModelOptions } from '@ai-sdk/anthropic'
import type { LanguageModel } from 'ai'

// One entry per LLM provider we hold an API key for. Add a provider by:
//   1. `bun add @ai-sdk/<provider>` (in apps/server),
//   2. adding a factory + options below, and
//   3. documenting its key env var in `.env.example`.
// API keys are NEVER hardcoded here — each provider SDK reads its own key from
// the environment (see `.env.example`). `providerOptions` carries per-provider
// request settings (here, extended thinking so reasoning streams to the UI)
// straight through to streamText, keeping the route provider-agnostic.
const providers = {
  google: {
    model: google('gemini-2.5-flash'),
    providerOptions: {
      google: {
        thinkingConfig: { thinkingBudget: 2048, includeThoughts: true },
      } satisfies GoogleLanguageModelOptions,
    },
  },
  anthropic: {
    model: anthropic('claude-haiku-4-5'),
    providerOptions: {
      anthropic: {
        thinking: { type: 'enabled', budgetTokens: 2000 },
      } satisfies AnthropicLanguageModelOptions,
    },
  },
} satisfies Record<string, { model: LanguageModel; providerOptions: unknown }>

export type ProviderId = keyof typeof providers

// Provider is chosen at runtime via LLM_PROVIDER, defaulting to Google (Gemini)
// — the key most likely to be configured locally.
const DEFAULT_PROVIDER: ProviderId = 'google'

export function chatProvider() {
  const id = process.env.LLM_PROVIDER ?? DEFAULT_PROVIDER
  if (!(id in providers)) {
    throw new Error(
      `Unknown LLM_PROVIDER "${id}". Available providers: ${Object.keys(providers).join(', ')}.`,
    )
  }
  return providers[id as ProviderId]
}
