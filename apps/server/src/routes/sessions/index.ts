import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { convertToModelMessages } from 'ai'
import { prisma } from '@arthurcode/database'
import { DEFAULT_MODEL_ID, getModelCredits } from '@arthurcode/ai/models'
import { chatAgent } from '../../agent'
import { persistChat } from '../../chat-store'
import { ingestUsage } from '@arthurcode/payments'
import { requireAuth, type AuthEnv } from '../../auth'
import { creditsMiddleware } from '../../credits'
import { sessionParamSchema, sendMessagesSchema } from './schema'

// Debit what the turn cost — the model's credit price from the registry, the
// same number the gate above checked. Charged once per successful generation,
// regardless of how many tool steps it took. Errors are logged and swallowed:
// by the time this runs the response has already streamed to the user, so a
// billing hiccup must not surface as a failed turn (same contract as
// persistChat/recordUsage).
async function spendMessageCredit(userId: string, modelId: string) {
  try {
    await ingestUsage({
      externalCustomerId: userId,
      credits: getModelCredits(modelId),
      metadata: { modelId },
    })
  } catch (err) {
    console.error('billing: failed to ingest usage', err)
  }
}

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
  // GET /sessions/:id/messages — a saved session's full history, oldest first, so
  // the CLI can reopen it as it was: text, reasoning, and every tool call with
  // its input and output (parts are stored whole). Scoped like the POST below:
  // an unknown or someone else's id is a 404. Parts go out as stored JSON; the
  // CLI validates them as UIMessages before rendering.
  .get('/:id/messages', zValidator('param', sessionParamSchema), async (c) => {
    const { id } = c.req.valid('param')
    const session = await prisma.session.findFirst({
      where: { id, userId: c.get('userId') },
      select: {
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, role: true, parts: true, metadata: true },
        },
      },
    })
    if (!session) return c.json({ error: 'not found' }, 404)
    return c.json({ messages: session.messages })
  })
  // POST /sessions/:id/messages — the streaming turn (formerly POST /chat). The
  // session id now comes from the path, not the body. Chaining `param` then
  // `json` validators gives the handler a typed id and a typed UIMessage[].
  .post(
    '/:id/messages',
    zValidator('param', sessionParamSchema),
    zValidator('json', sendMessagesSchema),
    // What a turn costs depends on the model, so this gate sits *after* the body
    // validator and reads the (already validated) model id. Still before any
    // real work: a caller who can't cover it gets a 402 instead of a model call.
    // The matching debit is in onFinish below.
    creditsMiddleware({
      requireCredits: (body) => {
        // Post-validation read: the schema has already constrained modelId to a
        // registry id or undefined, so this narrowing asserts nothing untrusted.
        const { modelId } = (body ?? {}) as { modelId?: string }
        return getModelCredits(modelId ?? DEFAULT_MODEL_ID)
      },
    }),
    async (c) => {
      const { id: sessionId } = c.req.valid('param')
      const { messages, modelId, modeId } = c.req.valid('json')
      const userId = c.get('userId')
      // Guard ownership before doing any work: only stream into (and persist to)
      // a session that belongs to the caller. An unknown or someone else's id is
      // a 404 — we don't reveal that it exists.
      const owned = await prisma.session.findFirst({
        where: { id: sessionId, userId },
        select: { id: true },
      })
      if (!owned) return c.json({ error: 'not found' }, 404)
      // The agent (agent.ts) owns the instructions, tool set, step bound, and
      // usage logging; the model is chosen per turn by id. The body's modelId is
      // optional — the CLI has no picker yet — so fall back to the registry
      // default. An unknown id never reaches here: the schema rejects it with a
      // 400. `stream` returns a promise, so await it before turning it into the
      // streamed response. Tools have no `execute`, so each call streams to the
      // CLI for client-side execution exactly as before. The userId scopes the
      // usage audit this turn records.
      const result = await chatAgent(userId, modelId ?? DEFAULT_MODEL_ID, modeId).stream({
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
          // The generation succeeded, so spend the credit the middleware
          // reserved. Debiting here (not up front) means a failed turn costs the
          // user nothing. Called as a statement, like persistChat — it handles
          // its own errors so billing can't break an already-streamed response.
          spendMessageCredit(userId, modelId ?? DEFAULT_MODEL_ID)
        },
      })
    },
  )
