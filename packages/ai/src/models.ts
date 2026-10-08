// A flat catalog of the models the coding agent offers, and what each costs.
// Metadata only — id, provider, label, list price — with no provider SDKs or API
// keys, so the CLI can import it (the /model picker, the footer label) without
// pulling SDKs into the TUI. ./provider turns an id into a runnable model, and
// the server bills each request from the pricing here. Add a model by appending
// one entry; `id` must be the provider-native id ./provider passes to
// anthropic(...) / google(...) / openai(...).

export type ModelProvider = "anthropic" | "google" | "openai";

export interface ModelInfo {
  // Provider-native model id (e.g. "claude-haiku-4-5", "gemini-2.5-flash").
  id: string;
  provider: ModelProvider;
  // Human-friendly name for the picker.
  label: string;
  // List API price in USD per 1M tokens — what a request costs *us*. What it
  // costs the user, in credits, is derived from this and the tokens actually
  // used (see creditsForUsage), so a price change is a one-line edit here.
  pricing: { input: number; output: number };
}

// Every request is billed for the tokens it used:
//
//   credits = (input × price.input + output × price.output) / 1M × MARKUP
//             ───────────────────────────────────────────────────────────
//                                CREDIT_VALUE_USD
//
// With a 2× markup and a $0.02 credit, that works out to *credits per 1k tokens
// = USD per 1M tokens ÷ 10*, which is the rate the /model picker shows:
//
//   model              $/1M in   $/1M out   credits/1k in   credits/1k out
//   claude-opus-4-8       5.00      25.00            0.5             2.5
//   claude-sonnet-5       3.00      15.00            0.3             1.5
//   gpt-5.2               1.75      14.00            0.175           1.4
//   claude-haiku-4-5      1.00       5.00            0.1             0.5
//   gemini-2.5-flash      0.30       2.50            0.03            0.25
//   gpt-5-mini            0.25       2.00            0.025           0.2
//
// Output includes reasoning tokens, which providers bill as output. Cached input
// is charged at the full input price — conservative, since providers discount
// cache reads. Sonnet 5 is costed at its standard $3/$15; its $2/$10
// introductory rate expired 2026-08-31. Revisit when list prices move.
export const models = [
  {
    id: "claude-opus-4-8",
    provider: "anthropic",
    label: "Claude Opus 4.8",
    pricing: { input: 5, output: 25 },
  },
  {
    id: "claude-sonnet-5",
    provider: "anthropic",
    label: "Claude Sonnet 5",
    pricing: { input: 3, output: 15 },
  },
  {
    id: "claude-haiku-4-5",
    provider: "anthropic",
    label: "Claude Haiku 4.5",
    pricing: { input: 1, output: 5 },
  },
  {
    id: "gemini-2.5-flash",
    provider: "google",
    label: "Gemini 2.5 Flash",
    pricing: { input: 0.3, output: 2.5 },
  },
  {
    id: "gpt-5.2",
    provider: "openai",
    label: "GPT-5.2",
    pricing: { input: 1.75, output: 14 },
  },
  {
    id: "gpt-5-mini",
    provider: "openai",
    label: "GPT-5 mini",
    pricing: { input: 0.25, output: 2 },
  },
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

// What one credit is worth: a $20 purchase grants 1000 (CREDITS_PER_PURCHASE in
// @arthurcode/payments — not imported, since that package is server-only and
// this one is loaded by the CLI).
export const CREDIT_VALUE_USD = 20 / 1000;

// What we charge over list price, covering payment fees and leaving a margin.
// At 2× the gross margin on every request is 50%.
export const MARKUP = 2;

// A typical coding request: the history and file contents resent on each step
// make input dominate. Used where a cost must be known *before* the tokens are —
// the pre-flight credit check and the estimate in the model picker.
const REFERENCE_REQUEST = { inputTokens: 20_000, outputTokens: 2_000 };

// Unknown ids price as the default model — callers that reach here with an
// unregistered id have already failed validation, so this is a safe floor
// rather than a free request.
function pricingFor(modelId: string): ModelInfo["pricing"] {
  return (getModel(modelId) ?? getModel(DEFAULT_MODEL_ID))?.pricing ?? {
    input: 0,
    output: 0,
  };
}

// What a request that used these tokens costs, in credits. Fractional, rounded
// *up* to a hundredth of a credit ($0.0002) so the user is never undercharged
// and the meter never sees float noise. (The epsilon stops 0.9 × 100 =
// 90.00000000000001 from rounding up to 0.91.)
export function creditsForUsage(
  modelId: string,
  usage: { inputTokens: number; outputTokens: number },
): number {
  const pricing = pricingFor(modelId);
  const usd =
    (usage.inputTokens * pricing.input + usage.outputTokens * pricing.output) /
    1_000_000;
  const credits = (usd * MARKUP) / CREDIT_VALUE_USD;
  return Math.max(0, Math.ceil(credits * 100 - 1e-9) / 100);
}

// What a typical request on this model costs — known up front, unlike the real
// charge. The server gates on it (a balance below this is "not enough credits");
// the actual debit is creditsForUsage once the tokens are counted.
export function estimateRequestCredits(modelId: string): number {
  return creditsForUsage(modelId, REFERENCE_REQUEST);
}

// Credits per 1k input and output tokens — the rate the /model picker shows.
export function creditRatePer1k(modelId: string): {
  input: number;
  output: number;
} {
  const pricing = pricingFor(modelId);
  // Rounded to a thousandth of a credit: the rates are display figures, and
  // without it 1.75 → 0.17500000000000002.
  const per1k = (usdPerMillion: number) =>
    Math.round(((usdPerMillion * MARKUP) / CREDIT_VALUE_USD) * 1000) / 1_000_000;
  return { input: per1k(pricing.input), output: per1k(pricing.output) };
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
