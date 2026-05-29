import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { streamText, convertToModelMessages, tool, stepCountIs } from 'ai'
import { z } from 'zod'
import { chatProvider } from '../../models'
import { recordUsage } from '../../usage-log'
import { persistChat } from '../../chat-store'
import { chatRequestSchema } from './schema'

// A tiny, deterministic tool so the CLI's ChatMessage can be exercised end to
// end: a known city streams through input-streaming → input-available →
// output-available, while an unknown city throws and surfaces as output-error.
const weather = tool({
  description:
    'Get the current temperature for a city. Only a few cities have a ' +
    'station; any other city throws.',
  inputSchema: z.object({
    city: z.string().describe('City name, e.g. "Tokyo"'),
  }),
  execute: async ({ city }) => {
    const stations: Record<string, number> = {
      tokyo: 17,
      london: 11,
      'são paulo': 24,
    }
    const celsius = stations[city.toLowerCase()]
    if (celsius === undefined) throw new Error(`No weather station for "${city}"`)
    return { city, celsius }
  },
})

// A route group is a self-contained Hono sub-app. It is mounted under its base
// path (`/chat`) in `app.ts`, so paths here are relative to that mount — `/`
// is `POST /chat`. Keep handlers chained off the `new Hono()` so the exported
// type carries full RPC inference up into `AppType`.
export const chat = new Hono().post(
  '/',
  zValidator('json', chatRequestSchema),
  async (c) => {
    const { id: sessionId, messages } = c.req.valid('json')
    const { model, providerOptions } = chatProvider()
    const result = streamText({
      model,
      messages: await convertToModelMessages(messages),
      tools: { weather },
      // Without a stop condition streamText runs a single step and halts after
      // the tool call; this lets it feed the result back and answer in text.
      stopWhen: stepCountIs(5),
      providerOptions,
      // Fire-and-forget local token audit. `totalUsage` aggregates every step,
      // so multi-step tool calls are counted in full. recordUsage swallows its
      // own errors, so a failed write never affects the streamed response.
      onFinish: ({ totalUsage }) => {
        void recordUsage({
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
        void persistChat({ sessionId, messages })
      },
    })
  },
)
