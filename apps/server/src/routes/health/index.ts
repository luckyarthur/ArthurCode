import { Hono } from 'hono'

// A route group with no request input needs no `schema.ts` — add one (see
// `routes/sessions/`) only when there's a body/query/param to validate. Mounted at
// `/health` in `app.ts`, so `/` is `GET /health`. Returning `c.json(...)` (not
// `c.text`) lets the response shape flow into the typed RPC client.
export const health = new Hono().get('/', (c) => c.json({ status: 'ok' }))
