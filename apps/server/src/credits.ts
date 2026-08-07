import { createMiddleware } from 'hono/factory'
import {
  assertHasCredits,
  InsufficientCreditsError,
  type CreditBalance,
} from '@arthurcode/payments'
import type { AuthEnv } from './auth'

// Credit gating for routes that cost the user something. Runs *after* requireAuth
// (it needs `c.get('userId')`), checks the caller can cover the operation, and
// either short-circuits with 402 Payment Required or lets the request through
// with the balance on `c.var.credits`.
//
// Checking up front means a user without credit is told so before we spend a
// model call on them. The matching debit happens after a successful generation —
// see the chat route's onFinish, which calls ingestUsage.

// Handlers behind this middleware can read the balance via `c.get('credits')`.
export type CreditsEnv = AuthEnv & { Variables: { credits: CreditBalance } }

export const creditsMiddleware = (opts: { requireCredits: number }) =>
  createMiddleware<CreditsEnv>(async (c, next) => {
    try {
      const credits = await assertHasCredits({
        externalCustomerId: c.get('userId'),
        credits: opts.requireCredits,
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
