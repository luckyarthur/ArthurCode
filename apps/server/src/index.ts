import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { streamText } from 'ai'
import { anthropic } from '@ai-sdk/anthropic'
import { APP_NAME } from '@arthurcode/shared'

const app = new Hono()
  .use(logger())
  .get('/', (c) => c.text(`Hello from ${APP_NAME} server`))
  .get('/health', (c) => c.json({ status: 'ok' }))
  .get('/hello/:name', (c) => c.json({ message: `Hello, ${c.req.param('name')}!` }))
  .get('/generate', (c) => {
    const prompt = c.req.query('prompt') ?? 'Say hi in one short sentence.'
    const result = streamText({
      model: anthropic('claude-haiku-4-5'),
      prompt,
    })
    return result.toTextStreamResponse()
  })

export type AppType = typeof app

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
}
