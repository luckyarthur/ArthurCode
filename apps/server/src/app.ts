import { Hono } from 'hono'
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
export const app = new Hono()
  .use(logger())
  .route('/sessions', sessions)
  .route('/health', health)
  .route('/usage', usage)
  .route('/api/billing', billing)

export type AppType = typeof app
