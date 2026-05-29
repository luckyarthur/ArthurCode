import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { streamText, convertToModelMessages, tool, stepCountIs } from 'ai'
import { anthropic, type AnthropicLanguageModelOptions } from '@ai-sdk/anthropic'
import { z } from 'zod'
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
    const { messages } = c.req.valid('json')
    const result = streamText({
      model: anthropic('claude-haiku-4-5'),
      messages: await convertToModelMessages(messages),
      tools: { weather },
      // Without a stop condition streamText runs a single step and halts after
      // the tool call; this lets it feed the result back and answer in text.
      stopWhen: stepCountIs(5),
      providerOptions: {
        anthropic: {
          thinking: { type: 'enabled', budgetTokens: 2000 },
        } satisfies AnthropicLanguageModelOptions,
      },
    })
    return result.toUIMessageStreamResponse()
  },
)
