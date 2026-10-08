import { Hono } from 'hono'
import { prisma } from '@arthurcode/database/client'

// Is the database reachable? A trivial `SELECT 1` round-trips the connection
// without touching any table. Swallow the error and report it as a boolean —
// the health check itself must never throw (a down database is a *reported*
// state, not a failed request).
async function databaseReachable(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`
    return true
  } catch {
    return false
  }
}

// A route group with no request input needs no `schema.ts` — add one (see
// `routes/sessions/`) only when there's a body/query/param to validate. Mounted at
// `/health` in `app.ts`, so `/` is `GET /health`. Returning `c.json(...)` (not
// `c.text`) lets the response shape flow into the typed RPC client.
//
// `status: 'ok'` answers "is the server process up?" — always 200 if you got a
// response at all. `database` is a *separate* axis: the server can be up while
// its database is down (in which case POST /sessions fails). Reporting both lets
// the CLI distinguish "server offline" from "server up, database down" instead
// of showing a green `server: ok` next to a session error.
export const health = new Hono().get('/', async (c) => {
  const database: 'up' | 'down' = (await databaseReachable()) ? 'up' : 'down'
  return c.json({ status: 'ok', database })
})
