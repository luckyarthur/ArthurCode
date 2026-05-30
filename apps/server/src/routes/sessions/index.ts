import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { streamText, convertToModelMessages, stepCountIs } from 'ai'
import { prisma } from '@arthurcode/database'
import { chatProvider } from '../../models'
import { agentTools } from '../../agent-tools'
import { recordUsage } from '../../usage-log'
import { persistChat } from '../../chat-store'
import { sessionParamSchema, sendMessagesSchema } from './schema'

// System prompt that turns the chat into a basic coding agent. The file tools
// are declared here (schema only) but execute on the CLI, against the directory
// the user launched it from; the guardrail there confines every operation to
// that directory, so the model is told it cannot reach anything outside it.
const SYSTEM_PROMPT = [
  'You are a coding agent operating inside the user\'s current working directory.',
  'Use the file tools to inspect and modify the project:',
  '- read_file / list_directory to understand the code before changing it,',
  '- write_file to create or overwrite a file,',
  '- edit_file (preferred) for targeted changes to an existing file.',
  'All paths are relative to the working directory, and nothing outside it is',
  'reachable — a path that escapes it is rejected. Read a file before editing it,',
  'and keep edits minimal. Briefly explain what you did after using tools.',
].join('\n')

// A route group is a self-contained Hono sub-app, mounted at `/sessions` in
// `app.ts`, so paths here are relative to that mount. Keep handlers chained off
// the `new Hono()` so the exported type carries full RPC inference into
// `AppType`.
export const sessions = new Hono()
  // POST /sessions — mint a new chat session. The server is authoritative for
  // id generation: create the row up front (id via @default(uuid())) and hand
  // the id back so the CLI can navigate to /sessions/:id. The turn's messages
  // are persisted later by POST /:id/messages.
  .post('/', async (c) => {
    const session = await prisma.session.create({ data: {} })
    return c.json({ id: session.id })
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
      const { model, providerOptions } = chatProvider()
      const result = streamText({
        model,
        system: SYSTEM_PROMPT,
        messages: await convertToModelMessages(messages),
        tools: agentTools,
        // Each tool call is one step; a coding turn can chain many (read, then
        // edit, then read again, …). Bound the loop generously so a single turn
        // can do real work but still terminates.
        stopWhen: stepCountIs(25),
        providerOptions,
        // Fire-and-forget local token audit. `totalUsage` aggregates every step,
        // so multi-step tool calls are counted in full. recordUsage swallows its
        // own errors, so a failed write never affects the streamed response.
        onFinish: ({ totalUsage }) => {
          recordUsage({
            provider: model.provider,
            model: model.modelId,
            usage: totalUsage,
          })
        },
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
          persistChat({ sessionId, messages })
        },
      })
    },
  )
