import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { consumeStream, convertToModelMessages, type UIMessage } from 'ai'
import { prisma } from '@arthurcode/database/client'
import { DEFAULT_MODEL_ID, estimateRequestCredits } from '@arthurcode/ai/models'
import { DEFAULT_MODE_ID } from '@arthurcode/ai/modes'
import { readMessageMetadata, type MessageMetadata } from '@arthurcode/ai/metadata'
import { chatAgent } from '../../agent'
import { persistChat } from '../../chat-store'
import { requireAuth, type AuthEnv } from '../../auth'
import { creditsMiddleware, spendCredits } from '../../credits'
import { hasContent, historyForModel } from '@arthurcode/ai/history'
import { rejectInvalid } from '../../validation'
import {
  createSessionSchema,
  sessionParamSchema,
  sendMessagesSchema,
} from './schema'

// The reply as it should be saved. A finished reply is kept as-is. An
// interrupted one is marked so, and dropped if nothing arrived before the stop.
// A failed one keeps whatever it produced plus the reason, so a reopened
// session shows the failure where it happened.
function finalReply(
  reply: UIMessage,
  outcome: { isAborted: boolean; failure: string | undefined },
): UIMessage | undefined {
  const metadata = readMessageMetadata(reply.metadata)
  if (outcome.failure) {
    // A call that failed before producing anything leaves no parts, and a
    // message with none fails UIMessage validation — which would make the whole
    // session unopenable. A bare step-start keeps it valid and renders nothing.
    const parts: UIMessage['parts'] =
      reply.parts.length > 0 ? reply.parts : [{ type: 'step-start' }]
    return { ...reply, parts, metadata: { ...metadata, error: outcome.failure } }
  }
  if (outcome.isAborted) {
    if (!hasContent(reply)) return undefined
    return { ...reply, metadata: { ...metadata, interrupted: true } }
  }
  return reply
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
  .post('/', zValidator('json', createSessionSchema, rejectInvalid), async (c) => {
    const { title, cwd } = c.req.valid('json')
    const session = await prisma.session.create({
      data: { userId: c.get('userId'), title, cwd },
    })
    return c.json({ id: session.id }, 201)
  })
  // GET /sessions — list the caller's saved sessions, most-recently-active
  // first. Only the fields a list view needs; dates as ISO strings so they
  // survive JSON with honest types for the RPC client. updatedAt is the last
  // turn (persistChat bumps it) — the order of the list, so it's what a list
  // should show beside each session. cwd is the project it ran in, null for a
  // session from before that was recorded.
  .get('/', async (c) => {
    const rows = await prisma.session.findMany({
      where: { userId: c.get('userId') },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, cwd: true, createdAt: true, updatedAt: true },
    })
    return c.json({
      sessions: rows.map((s) => ({
        id: s.id,
        title: s.title,
        cwd: s.cwd,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
      })),
    })
  })
  // GET /sessions/:id/messages — a saved session's full history, oldest first, so
  // the CLI can reopen it as it was: text, reasoning, and every tool call with
  // its input and output (parts are stored whole). Scoped like the POST below:
  // an unknown or someone else's id is a 404. Parts go out as stored JSON; the
  // CLI validates them as UIMessages before rendering. cwd comes along so the
  // CLI can tell whether the session started in the directory it's running in
  // — its tools run there, so one from elsewhere opens read-only.
  .get('/:id/messages', zValidator('param', sessionParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param')
    const session = await prisma.session.findFirst({
      where: { id, userId: c.get('userId') },
      select: {
        cwd: true,
        messages: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, role: true, parts: true, metadata: true },
        },
      },
    })
    if (!session) return c.json({ error: 'not found' }, 404)
    return c.json({ cwd: session.cwd, messages: session.messages })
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
        // cwd: the directory the session's tools run in, told to the model.
        select: { id: true, cwd: true },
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
      const turnModeId = modeId ?? DEFAULT_MODE_ID
      const startedAt = Date.now()
      // When this request continues a reply (a client-side tool call came
      // back), carry its earlier time forward so the duration covers the
      // whole reply rather than just this leg.
      const last = messages.at(-1)
      const priorMs =
        last?.role === 'assistant'
          ? (readMessageMetadata(last.metadata).durationMs ?? 0)
          : 0
      // Set by onError if the model call fails, read back by onFinish.
      let failure: string | undefined

      const result = await chatAgent(userId, turnModelId, modeId, owned.cwd).stream({
        // historyForModel drops failed and empty replies (@arthurcode/ai/history);
        // ignoreIncompleteToolCalls drops a tool call whose result never came
        // back — the CLI quit mid-tool — which providers would reject.
        messages: await convertToModelMessages(historyForModel(messages), {
          ignoreIncompleteToolCalls: true,
        }),
        // The request's own signal: when the CLI aborts (Esc, or a new message
        // sent mid-reply) the connection closes, Bun fires this, and the model
        // call is cancelled instead of generating — and costing — for nobody.
        abortSignal: c.req.raw.signal,
      })
      return result.toUIMessageStreamResponse({
        // Persistence mode: originalMessages gives onFinish the full, merged
        // conversation (incoming history + the new assistant message), and
        // generateMessageId stamps the assistant message with a stable id up
        // front so the id we stream to the client matches the one we store.
        originalMessages: messages,
        generateMessageId: () => crypto.randomUUID(),
        // Stamp the reply with the model and mode that produced it when it
        // starts, and its duration when it finishes; the two merge. Stored with
        // the message, so the CLI can label each reply — live and reopened.
        messageMetadata: ({ part }): MessageMetadata | undefined => {
          if (part.type === 'start') {
            return { modelId: turnModelId, modeId: turnModeId }
          }
          if (part.type === 'finish') {
            return { durationMs: priorMs + Date.now() - startedAt }
          }
          return undefined
        },
        // What the CLI shows when the model call fails (the default is a bare
        // "An error occurred."). Provider errors — a bad API key, an unknown
        // model, an overloaded API — carry a message worth showing.
        onError: (error) => {
          console.error('chat: model call failed', error)
          failure = (
            error instanceof Error ? error.message : 'The model request failed'
          ).slice(0, 500)
          return failure
        },
        // Read the stream to the end on the server whatever the client does, so
        // onFinish runs — and the reply is saved — even after the CLI has
        // disconnected mid-reply.
        consumeSseStream: consumeStream,
        onFinish: ({ messages, responseMessage, isAborted }) => {
          // The reply is saved on its own terms (finalReply may mark or drop
          // it); everything before it is saved as-is.
          persistChat({
            sessionId,
            userId,
            messages: messages.filter((m) => m.id !== responseMessage.id),
            reply: finalReply(responseMessage, { isAborted, failure }),
          })
          // An interrupted request never reaches the agent's usage sink — the
          // model call was cancelled before it reported tokens — so bill it
          // here, at the typical-request estimate. Otherwise stopping a reply
          // just before it ends would make it free.
          if (isAborted) spendCredits({ userId, modelId: turnModelId })
        },
      })
    },
  )
