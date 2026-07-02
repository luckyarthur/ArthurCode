import { createChatAgent } from '@arthurcode/ai'
import { chatProvider } from './models'
import { recordUsage } from './usage-log'

// Server-side wiring for the chat agent. The agent itself — instructions, tool
// set, step bound — lives in @arthurcode/ai; here we inject the two things that
// are the server's to own: the runtime-selected provider (models.ts, which holds
// the API keys) and the usage sink (recordUsage, which writes to Postgres). This
// keeps provider SDKs and Prisma out of the shared AI package.
//
// Mirrors chatProvider(): a factory rather than a module-level singleton so the
// provider stays swappable at runtime via LLM_PROVIDER without a restart.
export function chatAgent(userId: string) {
  const { model, providerOptions } = chatProvider()
  return createChatAgent({
    model,
    providerOptions,
    // Fire-and-forget local token audit; recordUsage swallows its own errors, so
    // a failed write never affects the streamed response. The provider/model ids
    // come from the model we just selected, and userId scopes the audit to the
    // caller so GET /usage totals are per-user.
    onUsage: (usage) => {
      recordUsage({
        userId,
        provider: model.provider,
        model: model.modelId,
        usage,
      })
    },
  })
}
