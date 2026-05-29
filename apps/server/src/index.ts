import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { streamText, convertToModelMessages, safeValidateUIMessages } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { APP_NAME } from '@arthurcode/shared'

const app = new Hono()
  .use(logger())
  .get('/', (c) => c.text(`Hello from ${APP_NAME} server`))
  .get('/health', (c) => c.json({ status: 'ok' }))
  .get('/hello/:name', (c) => c.json({ message: `Hello, ${c.req.param('name')}!` }))
  .post(
    '/chat',
    zValidator('json', z.object({ messages: z.array(z.unknown()).min(1) })),
    async (c) => {
      const { messages } = c.req.valid('json')
      // zValidator confirms the envelope; safeValidateUIMessages narrows the
      // opaque message parts to UIMessage[] at runtime (no `as` cast).
      const validated = await safeValidateUIMessages({ messages })
      if (!validated.success) {
        return c.json({ error: 'Invalid chat messages' }, 400)
      }
      const result = streamText({
        model: anthropic('claude-haiku-4-5'),
        messages: await convertToModelMessages(validated.data),
      })
      return result.toUIMessageStreamResponse()
    },
  )

export type AppType = typeof app

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
}
