import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { LanguageModelUsage } from 'ai'

// Append-only local audit of token usage — one JSON object per line (JSONL).
// Anchored to the server app dir (not cwd) so the path is stable regardless of
// where the process is launched, and matched by the root .gitignore `*.log`
// rule so it stays local and is never committed.
const LOG_PATH = join(import.meta.dir, '..', 'usage.log')

export async function recordUsage(entry: {
  userId: string
  provider: string
  model: string
  usage: LanguageModelUsage
}): Promise<void> {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    userId: entry.userId,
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

export interface UsageTotals {
  requests: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
}

// The fields we read: userId to filter by owner, plus the token counts to sum.
// Each was written as `number | null` by recordUsage, but parse defensively
// (nullish) so a hand-edited or partial line can't throw. userId is optional so
// pre-auth lines (written before this change) parse but never match a caller.
const entrySchema = z.object({
  userId: z.string().nullish(),
  inputTokens: z.number().nullish(),
  outputTokens: z.number().nullish(),
  totalTokens: z.number().nullish(),
})

// Read the JSONL audit and fold the caller's entries into running totals.
// Tolerant by design: a missing file means "nothing logged yet" (all zeros),
// and any malformed line is skipped rather than aborting the whole tally. Only
// lines whose userId matches are counted, so the totals are per-user.
export async function readUsageTotals(userId: string): Promise<UsageTotals> {
  const totals: UsageTotals = {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
  }
  let content: string
  try {
    content = await readFile(LOG_PATH, 'utf8')
  } catch {
    return totals
  }
  for (const line of content.split('\n')) {
    if (!line.trim()) continue
    let json: unknown
    try {
      json = JSON.parse(line)
    } catch {
      continue
    }
    const parsed = entrySchema.safeParse(json)
    if (!parsed.success || parsed.data.userId !== userId) continue
    totals.requests += 1
    totals.inputTokens += parsed.data.inputTokens ?? 0
    totals.outputTokens += parsed.data.outputTokens ?? 0
    totals.totalTokens += parsed.data.totalTokens ?? 0
  }
  return totals
}
