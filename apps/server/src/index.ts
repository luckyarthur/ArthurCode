import { app } from './app'

// Entry point only: wire the Hono app into the Bun server adapter and re-export
// the route-table type for the RPC client. All routing lives in `app.ts` and
// `routes/`.
export type { AppType } from './app'

// idleTimeout: Bun closes a connection that sends nothing for this many seconds,
// and its default is 10. A chat turn is one long streamed response that can sit
// silent while the model works — a large context's time to first token, a long
// reasoning pause — and at 10s the stream would be cut mid-turn. 255 is the
// most Bun allows.
export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
  idleTimeout: 255,
}
