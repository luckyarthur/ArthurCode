import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { logger } from 'hono/logger'
import { sessions } from './routes/sessions'
import { health } from './routes/health'
import { usage } from './routes/usage'
import { billing } from './routes/billing'

// Route table — the single source of truth for registering route groups.
// Add an endpoint by creating `routes/<name>/` (copy `routes/sessions/` as the
// template) and chaining another `.route('/<name>', <group>)` below. Keep the
// calls chained so `typeof app` carries every route into `AppType` for the
// typed RPC client.
//
// Every failure leaves as JSON with one shape, { error: string } — what the
// CLI's getErrorMessage reads. A thrown HTTPException (validation, an explicit
// 4xx) keeps its status and message; anything else is logged here and answered
// with a generic 500, so internals never reach the client.
export const app = new Hono()
  .use(logger())
  .onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ error: error.message || 'Request failed' }, error.status)
    }
    console.error('Unhandled server error', error)
    return c.json({ error: 'Internal server error' }, 500)
  })
  .notFound((c) => c.json({ error: 'Not found' }, 404))
  .route('/sessions', sessions)
  .route('/health', health)
  .route('/usage', usage)
  .route('/api/billing', billing)

export type AppType = typeof app
