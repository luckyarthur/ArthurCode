import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { convertToModelMessages } from 'ai'
import { prisma } from '@arthurcode/database'
import { chatAgent } from '../../agent'
import { persistChat } from '../../chat-store'
import { requireAuth, type AuthEnv } from '../../auth'
import { sessionParamSchema, sendMessagesSchema } from './schema'

// A route group is a self-contained Hono sub-app, mounted at `/sessions` in
// `app.ts`, so paths here are relative to that mount. Keep handlers chained off
// the `new Hono()` so the exported type carries full RPC inference into
// `AppType`.
//
// Every route here touches a user's chat data, so the group self-protects: the
// `requireAuth` middleware verifies the Clerk token and exposes `c.get('userId')`
// (typed via AuthEnv), and each handler scopes its queries to that id so a user
// only ever sees their own sessions.
export const sessions = new Hono<AuthEnv>()
  .use('*', requireAuth)
  // POST /sessions — mint a new chat session owned by the caller. The server is
  // authoritative for id generation: create the row up front (id via
  // @default(uuid())) and hand the id back so the CLI can navigate to
  // /sessions/:id. The turn's messages are persisted later by POST /:id/messages.
  .post('/', async (c) => {
    const session = await prisma.session.create({
      data: { userId: c.get('userId') },
    })
    return c.json({ id: session.id })
  })
  // GET /sessions — list the caller's saved sessions, most-recently-active
  // first. Only the fields a list view needs; dates as ISO strings so they
  // survive JSON with honest types for the RPC client.
  .get('/', async (c) => {
    const rows = await prisma.session.findMany({
      where: { userId: c.get('userId') },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, createdAt: true },
    })
    return c.json({
      sessions: rows.map((s) => ({
        id: s.id,
        title: s.title,
        createdAt: s.createdAt.toISOString(),
      })),
    })
  })
  // POST /sessions/:id/messages — the streaming turn (formerly POST /chat). The
  // session id now comes from the path, not the body. Chaining `param` then
  // `json` validators gives the handler a typed id and a typed UIMessage[].
  .post(
    '/:id/messages',
    zValidator('param', sessionParamSchema),
    zValidator('json', sendMessagesSchema),
    async (c) => {
      const { id: sessionId } = c.req.valid('param')
      const { messages } = c.req.valid('json')
      const userId = c.get('userId')
      // Guard ownership before doing any work: only stream into (and persist to)
      // a session that belongs to the caller. An unknown or someone else's id is
      // a 404 — we don't reveal that it exists.
      const owned = await prisma.session.findFirst({
        where: { id: sessionId, userId },
        select: { id: true },
      })
      if (!owned) return c.json({ error: 'not found' }, 404)
      // The agent (agent.ts) owns the model, instructions, tool set, step bound,
      // and usage logging. `stream` returns a promise, so await it before turning
      // it into the streamed response. Tools have no `execute`, so each call
      // streams to the CLI for client-side execution exactly as before. The
      // userId scopes the usage audit this turn records.
      const result = await chatAgent(userId).stream({
        messages: await convertToModelMessages(messages),
      })
      return result.toUIMessageStreamResponse({
        // Persistence mode: originalMessages gives onFinish the full, merged
        // conversation (incoming history + the new assistant message), and
        // generateMessageId stamps the assistant message with a stable id up
        // front so the id we stream to the client matches the one we store —
        // which is what lets the next turn's createMany skip it as a duplicate.
        originalMessages: messages,
        generateMessageId: () => crypto.randomUUID(),
        onFinish: ({ messages }) => {
          persistChat({ sessionId, userId, messages })
        },
      })
    },
  )
