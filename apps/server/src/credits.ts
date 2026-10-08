import { createMiddleware } from 'hono/factory'
import type { LanguageModelUsage } from 'ai'
import {
  assertHasCredits,
  ingestUsage,
  InsufficientCreditsError,
  type CreditBalance,
} from '@arthurcode/payments'
import { creditsForUsage, estimateRequestCredits } from '@arthurcode/ai/models'
import type { AuthEnv } from './auth'

// Credit gating for routes that cost the user something. Runs *after* requireAuth
// (it needs `c.get('userId')`), checks the caller can cover the operation, and
// either short-circuits with 402 Payment Required or lets the request through
// with the balance on `c.var.credits`.
//
// Checking up front means a user without credit is told so before we spend a
// model call on them. What a request will cost isn't known until its tokens are
// counted, so the gate checks a typical request's estimate; the matching debit,
// spendCredits below, charges what it actually used.

// Handlers behind this middleware can read the balance via `c.get('credits')`.
export type CreditsEnv = AuthEnv & { Variables: { credits: CreditBalance } }

// `requireCredits` is either a flat amount or a resolver over the request's
// validated JSON body — the chat route uses the latter, because what a turn
// costs depends on the model it picked. A resolver must be mounted *after* the
// body validator, so what it receives has already passed the schema. Passing the
// body (rather than the Context) keeps this middleware independent of any one
// route's validator types.
export const creditsMiddleware = (opts: {
  requireCredits: number | ((body: unknown) => number)
}) =>
  createMiddleware<CreditsEnv>(async (c, next) => {
    const required =
      typeof opts.requireCredits === 'function'
        ? opts.requireCredits(
            (c.req as { valid?: (target: 'json') => unknown }).valid?.('json'),
          )
        : opts.requireCredits
    try {
      const credits = await assertHasCredits({
        externalCustomerId: c.get('userId'),
        credits: required,
      })
      c.set('credits', credits)
    } catch (error) {
      if (error instanceof InsufficientCreditsError) {
        return c.json(
          {
            error: 'insufficient credits',
            required: error.required,
            balance: error.balance,
          },
          402,
        )
      }
      throw error // billing is unreachable/misconfigured — not the user's fault
    }
    await next()
  })

// Debit a finished request: the tokens it actually used, priced by the model's
// registry entry (creditsForUsage). Runs from the agent's usage sink, which fires
// only when a generation completes — a failed or aborted request costs nothing.
//
// Each request is billed on its own. A coding turn that calls tools spans
// several requests (each tool result comes back as a new one, history and all),
// and each costs what it used.
//
// Errors are logged and swallowed: by now the response has streamed, so a
// billing hiccup must not surface as a failed turn (same contract as
// persistChat/recordUsage).
export async function spendCredits(opts: {
  userId: string
  modelId: string
  // Absent when the request never reported usage — an interrupted request.
  usage?: LanguageModelUsage
}) {
  const { inputTokens, outputTokens } = opts.usage ?? {}
  // No usage — a provider that doesn't report it, or a request the user
  // interrupted (the provider still billed the prompt and whatever streamed) —
  // would make the request free; charge the typical-request estimate instead.
  const credits =
    inputTokens === undefined || outputTokens === undefined
      ? estimateRequestCredits(opts.modelId)
      : creditsForUsage(opts.modelId, { inputTokens, outputTokens })
  if (credits <= 0) return
  try {
    await ingestUsage({
      externalCustomerId: opts.userId,
      credits,
      metadata: {
        modelId: opts.modelId,
        inputTokens: inputTokens ?? 0,
        outputTokens: outputTokens ?? 0,
      },
    })
  } catch (err) {
    console.error('billing: failed to ingest usage', err)
  }
}
