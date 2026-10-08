import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { convertToModelMessages } from 'ai'
import { prisma } from '@arthurcode/database/client'
import { DEFAULT_MODEL_ID, estimateRequestCredits } from '@arthurcode/ai/models'
import { DEFAULT_MODE_ID } from '@arthurcode/ai/modes'
import { chatAgent } from '../../agent'
import { persistChat } from '../../chat-store'
import { requireAuth, type AuthEnv } from '../../auth'
import { creditsMiddleware } from '../../credits'
import { rejectInvalid } from '../../validation'
import {
  createSessionSchema,
  sessionParamSchema,
  sendMessagesSchema,
} from './schema'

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
  .post('/', zValidator('json', createSessionSchema, rejectInvalid), async (c) => {
    const { title, cwd } = c.req.valid('json')
    const session = await prisma.session.create({
      data: { userId: c.get('userId'), title, cwd },
    })
    return c.json({ id: session.id }, 201)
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
  .get('/:id/messages', zValidator('param', sessionParamSchema, rejectInvalid), async (c) => {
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
    zValidator('param', sessionParamSchema, rejectInvalid),
    zValidator('json', sendMessagesSchema, rejectInvalid),
    // What a request costs depends on the model, so this gate sits *after* the
    // body validator and reads the (already validated) model id. Still before
    // any real work: a caller who can't cover a typical request on that model
    // gets a 402 instead of a model call. The debit — for the tokens actually
    // used — is the agent's usage sink (see ../../agent.ts).
    creditsMiddleware({
      requireCredits: (body) => {
        // Post-validation read: the schema has already constrained modelId to a
        // registry id or undefined, so this narrowing asserts nothing untrusted.
        const { modelId } = (body ?? {}) as { modelId?: string }
        return estimateRequestCredits(modelId ?? DEFAULT_MODEL_ID)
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
      // optional (an older client may not send it), so fall back to the
      // registry default. An unknown id never reaches here: the schema rejects it with a
      // 400. `stream` returns a promise, so await it before turning it into the
      // streamed response. Tools have no `execute`, so each call streams to the
      // CLI for client-side execution exactly as before. The userId scopes the
      // usage audit this turn records.
      const turnModelId = modelId ?? DEFAULT_MODEL_ID
      const result = await chatAgent(userId, turnModelId, modeId).stream({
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
        // Stamp the assistant message with the model and mode that produced it,
        // on the stream's start event. It's stored with the message (persistChat
        // keeps metadata), so the CLI can name both under each reply — in a live
        // turn and in a session reopened later, even after /model or /mode has
        // changed.
        messageMetadata: ({ part }) =>
          part.type === 'start'
            ? { modelId: turnModelId, modeId: modeId ?? DEFAULT_MODE_ID }
            : undefined,
        onFinish: ({ messages }) => {
          persistChat({ sessionId, userId, messages })
        },
      })
    },
  )
