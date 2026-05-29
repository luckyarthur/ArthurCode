import { Hono } from 'hono'
import { readUsageTotals } from '../../usage-log'

// Read-only summary of the local token audit (see usage-log.ts). Returns the
// running totals as JSON so the CLI can show a live tally. No input to
// validate, so no schema.ts here.
export const usage = new Hono().get('/', async (c) => {
  return c.json(await readUsageTotals())
})
