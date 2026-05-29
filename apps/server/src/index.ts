import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { streamText, convertToModelMessages, safeValidateUIMessages } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { APP_NAME } from '@arthurcode/shared'

// The full UIMessage shape (a deep, evolving discriminated union of part types)
// is validated by the AI SDK's own `safeValidateUIMessages`. We fold that
// validator into the Zod schema via an async transform so `zValidator` stays the
// single source of truth and `c.req.valid('json')` is honestly typed as
// `UIMessage[]` — no second pass and no `as` cast in the handler.
const chatRequestSchema = z.object({
  messages: z
    .array(z.unknown())
    .min(1)
    .transform(async (messages, ctx) => {
      const result = await safeValidateUIMessages({ messages })
      if (!result.success) {
        ctx.addIssue(result.error.message)
        return z.NEVER
      }
      return result.data
    }),
})

const app = new Hono()
  .use(logger())
  .get('/', (c) => c.text(`Hello from ${APP_NAME} server`))
  .get('/health', (c) => c.json({ status: 'ok' }))
  .get('/hello/:name', (c) => c.json({ message: `Hello, ${c.req.param('name')}!` }))
  .post('/chat', zValidator('json', chatRequestSchema), async (c) => {
    const { messages } = c.req.valid('json')
    const result = streamText({
      model: anthropic('claude-haiku-4-5'),
      messages: await convertToModelMessages(messages),
    })
    return result.toUIMessageStreamResponse()
  })

export type AppType = typeof app

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
}
