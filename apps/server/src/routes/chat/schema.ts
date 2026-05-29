import { z } from 'zod'
import { safeValidateUIMessages } from 'ai'

// The full UIMessage shape (a deep, evolving discriminated union of part types)
// is validated by the AI SDK's own `safeValidateUIMessages`. We fold that
// validator into the Zod schema via an async transform so `zValidator` stays the
// single source of truth and `c.req.valid('json')` is honestly typed as
// `UIMessage[]` — no second pass and no `as` cast in the handler.
export const chatRequestSchema = z.object({
  // The chat/session id `useChat({ id })` sends in every request body (see
  // DefaultChatTransport). We key persisted sessions on it. zod strips the
  // transport's other extras (trigger, messageId) since we don't need them.
  id: z.string().min(1),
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
