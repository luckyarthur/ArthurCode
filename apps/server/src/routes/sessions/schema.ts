import { z } from 'zod'
import { safeValidateUIMessages } from 'ai'

// The session id is minted by `POST /sessions` and lives in the URL from then
// on, so the path param is the single source of truth for which session a turn
// belongs to. `useChat` still puts an `id` in the request body, but the message
// schema below drops it (zod strips unknown keys) — we read the id from here.
export const sessionParamSchema = z.object({
  id: z.string().min(1),
})

// `POST /sessions/:id/messages` body. Only `messages` matters; the AI SDK's
// DefaultChatTransport also sends id/trigger/messageId, which zod strips. The
// full UIMessage shape (a deep, evolving discriminated union of part types) is
// validated by the SDK's own `safeValidateUIMessages`, folded into the Zod
// schema via an async transform so `zValidator` stays the single source of truth
// and `c.req.valid('json')` is honestly typed as `UIMessage[]` — no second pass
// and no `as` cast in the handler.
export const sendMessagesSchema = z.object({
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
