import { Hono } from 'hono'
import { createCreditCheckout, getCreditBalance } from '@arthurcode/payments'
import { requireAuth, type AuthEnv } from '../../auth'
import { zValidator } from '@hono/zod-validator'
import { checkoutSchema } from './schema'
import { rejectInvalid } from '../../validation'

// Billing lives on the server because @arthurcode/payments talks to Polar with
// an organization access token — the CLI must never hold that. The CLI reaches
// these routes through the typed RPC client instead.
//
// Every route is per-user, so the group self-protects with requireAuth and keys
// Polar on `c.get('userId')` (the Clerk id, used as Polar's external customer
// id). No webhooks: a completed purchase simply shows up as a higher balance.
export const billing = new Hono<AuthEnv>()
  .use('*', requireAuth)
  // POST /api/billing/checkout — start a purchase, returning the hosted Polar
  // checkout URL for the client to open in a browser.
  .post('/checkout', zValidator('json', checkoutSchema, rejectInvalid), async (c) => {
    const { successUrl } = c.req.valid('json')
    const checkout = await createCreditCheckout({
      userId: c.get('userId'),
      ...(successUrl ? { successUrl } : {}),
    })
    return c.json({ url: checkout.url })
  })
  // GET /api/billing/usage — metered usage so far: what's been credited and
  // what's been spent against it.
  .get('/usage', async (c) => {
    const { credited, consumed } = await getCreditBalance(c.get('userId'))
    return c.json({ credited, consumed })
  })
  // GET /api/billing/balance — credits remaining (credited − consumed).
  .get('/balance', async (c) => {
    const { balance } = await getCreditBalance(c.get('userId'))
    return c.json({ balance })
  })
