import { z } from 'zod'
import { safeValidateUIMessages } from 'ai'
import { models, type ModelId } from '@arthurcode/ai/models'
import { modes, type ModeId } from '@arthurcode/ai/modes'
import { sessionTitle } from '@arthurcode/shared'

// Every id in the flat model registry (@arthurcode/ai/models), as an enum built
// from `models` so it can never drift from what's actually registered.
// Validating here means an unknown model is rejected at the edge with a 400 that
// lists what's valid ("Invalid option: expected one of …"), instead of throwing
// from resolveModel() deep inside the handler — after the ownership check and
// mid-stream setup. z.enum rather than a union of literals: same inferred type,
// but its error names the valid options, where a union's just says "Invalid
// input".
//
// The assertion only fixes the *arity* z.enum requires (a non-empty tuple); the
// registry is non-empty by construction, and every element is still a real id —
// nothing about the runtime values is being asserted away.
const modelIds = models.map((model) => model.id) as [ModelId, ...ModelId[]]

export const codingAgentModelIdSchema = z.enum(modelIds)

// Same shape for modes: an enum built from the registry, so an unknown mode is a
// 400 rather than something the agent has to interpret. Mode decides which tools
// the turn gets, so this is a capability boundary — worth rejecting at the edge
// rather than defaulting silently.
const modeIds = modes.map((mode) => mode.id) as [ModeId, ...ModeId[]]

export const codingAgentModeIdSchema = z.enum(modeIds)

// `POST /sessions` body. The title is cut server-side with the same rule the
// CLI uses (sessionTitle, in @arthurcode/shared), so a client can't store an
// over-long or untrimmed one; the raw bound just caps what we'll read. `cwd` is
// the directory the CLI was launched in — the agent's workspace for the session.
export const createSessionSchema = z.object({
  title: z
    .string()
    .max(10_000)
    .transform(sessionTitle)
    .pipe(z.string().min(1, 'title is empty')),
  cwd: z.string().max(4096).optional(),
})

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
  // Which model to run this turn on. Optional this round: the CLI doesn't send it
  // yet (there's no model picker), so the route falls back to the registry
  // default. When present it must be a known registry id — see
  // codingAgentModelIdSchema above.
  modelId: codingAgentModelIdSchema.optional(),
  // Which mode the turn runs in, deciding the agent's tool set. Optional so an
  // older client still works; the route falls back to the registry default.
  modeId: codingAgentModeIdSchema.optional(),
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
