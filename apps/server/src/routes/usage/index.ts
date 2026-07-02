import { Hono } from 'hono'
import { readUsageTotals } from '../../usage-log'
import { requireAuth, type AuthEnv } from '../../auth'

// Read-only summary of the caller's token audit (see usage-log.ts). Returns the
// running totals as JSON so the CLI can show a live tally. Protected and scoped
// to the authenticated user, so the tally reflects only their own usage.
export const usage = new Hono<AuthEnv>()
  .use('*', requireAuth)
  .get('/', async (c) => {
    return c.json(await readUsageTotals(c.get('userId')))
  })
