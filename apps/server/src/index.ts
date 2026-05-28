import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { APP_NAME } from '@arthurcode/shared'

const app = new Hono()
  .use(logger())
  .get('/', (c) => c.text(`Hello from ${APP_NAME} server`))
  .get('/health', (c) => c.json({ status: 'ok' }))
  .get('/hello/:name', (c) => c.json({ message: `Hello, ${c.req.param('name')}!` }))

export type AppType = typeof app

export default {
  port: Number(process.env.PORT ?? 3000),
  fetch: app.fetch,
}
