import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { chat } from './routes/chat'
import { health } from './routes/health'

// Route table — the single source of truth for registering route groups.
// Add an endpoint by creating `routes/<name>/` (copy `routes/chat/` as the
// template) and chaining another `.route('/<name>', <group>)` below. Keep the
// calls chained so `typeof app` carries every route into `AppType` for the
// typed RPC client.
export const app = new Hono()
  .use(logger())
  .route('/chat', chat)
  .route('/health', health)

export type AppType = typeof app
