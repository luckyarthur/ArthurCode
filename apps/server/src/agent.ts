import { createChatAgent } from '@arthurcode/ai'
import { getModel } from '@arthurcode/ai/models'
import { recordUsage } from './usage-log'
import { spendCredits } from './credits'

// Server-side wiring for the chat agent. Everything about *the agent* —
// instructions, tool set, step bound, and which model a modelId maps to — lives
// in @arthurcode/ai. The server injects only what's its to own: the usage sink,
// which writes the local token audit (recordUsage) and bills the request for the
// tokens it used (spendCredits), keeping Prisma and Polar out of the shared
// package.
//
// `modelId` is an argument rather than a constant, so which model a turn runs on
// is the caller's choice — the route passes whatever the CLI sent (validated
// against the registry), falling back to the default. A factory, not a
// module-level singleton, so that choice can differ per turn without a restart.
export function chatAgent(
  userId: string,
  modelId: string,
  modeId?: string,
  cwd?: string | null,
) {
  // The registry is the source of truth for a model's provider, so the audit
  // records the same provider the agent will actually call.
  const info = getModel(modelId)
  return createChatAgent({
    modelId,
    modeId,
    cwd,
    // Fire-and-forget local token audit; recordUsage swallows its own errors, so
    // a failed write never affects the streamed response. userId scopes the audit
    // to the caller so GET /usage totals are per-user.
    onUsage: (usage) => {
      recordUsage({
        userId,
        provider: info?.provider ?? 'unknown',
        model: modelId,
        usage,
      })
      spendCredits({ userId, modelId, usage })
    },
  })
}
