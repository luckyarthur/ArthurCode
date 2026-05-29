import { appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { LanguageModelUsage } from 'ai'

// Append-only local audit of token usage — one JSON object per line (JSONL).
// Anchored to the server app dir (not cwd) so the path is stable regardless of
// where the process is launched, and matched by the root .gitignore `*.log`
// rule so it stays local and is never committed.
const LOG_PATH = join(import.meta.dir, '..', 'usage.log')

export async function recordUsage(entry: {
  provider: string
  model: string
  usage: LanguageModelUsage
}): Promise<void> {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    provider: entry.provider,
    model: entry.model,
    inputTokens: entry.usage.inputTokens ?? null,
    outputTokens: entry.usage.outputTokens ?? null,
    totalTokens: entry.usage.totalTokens ?? null,
  })
  try {
    await appendFile(LOG_PATH, line + '\n')
  } catch (err) {
    // Auditing must never break a chat response — log and move on.
    console.error('usage-log: failed to record usage', err)
  }
}
