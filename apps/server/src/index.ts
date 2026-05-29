import { app } from './app'

// Entry point only: wire the Hono app into the Bun server adapter and re-export
// the route-table type for the RPC client. All routing lives in `app.ts` and
// `routes/`.
export type { AppType } from './app'

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
}
