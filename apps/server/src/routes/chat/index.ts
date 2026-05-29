import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { streamText, convertToModelMessages } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { chatRequestSchema } from './schema'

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
    })
    return result.toUIMessageStreamResponse()
  },
)
