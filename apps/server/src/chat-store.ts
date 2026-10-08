import { Prisma } from '@arthurcode/database'
import { prisma } from '@arthurcode/database/client'
import type { UIMessage } from 'ai'

// Single owner of chat persistence (mirrors usage-log.ts). The /chat route
// calls persistChat once a turn's stream finishes; everything DB-related lives
// here so the route stays provider- and storage-agnostic.
//
// Idempotent across turns: the client re-sends the full history on every
// request, and UIMessage ids are stable, so createMany + skipDuplicates inserts
// only the rows we don't already have (this turn's user + assistant messages).
//
// Tolerant by design: persistence must never delay or break the streamed chat
// response, so a DB failure is logged and swallowed — exactly like recordUsage.
//
// The reply itself is upserted, not inserted. A turn that calls a tool spans
// several requests, and each one *continues* the same assistant message (same
// id) once the CLI sends the tool's result back. Inserting with skipDuplicates
// would keep the first version — cut off at the first tool call — and drop
// every later one, so a reopened session would show a truncated reply.
export async function persistChat(input: {
  sessionId: string
  userId: string
  // Everything before the reply. Inserted once; rows already stored are skipped.
  messages: UIMessage[]
  // The reply this request produced or extended, kept out of `messages`;
  // written over any earlier version. Absent when there's no reply worth
  // keeping (e.g. interrupted before its first token) — the rest of the
  // conversation is still saved.
  reply?: UIMessage
}): Promise<void> {
  try {
    // The session row is normally created up front by `POST /sessions`, so this
    // upsert lands on the update branch and bumps updatedAt to mark last
    // activity; the create branch is a safety net if the row is somehow missing
    // (and must carry the owner, since userId is required). We set updatedAt
    // explicitly because @updatedAt is skipped on an empty update payload
    // (Prisma only auto-stamps it when the update changes something).
    await prisma.session.upsert({
      where: { id: input.sessionId },
      create: { id: input.sessionId, userId: input.userId },
      update: { updatedAt: new Date() },
    })

    // Stamp createdAt from each message's position instead of leaving it to the
    // column default. Postgres's now() is the transaction's start time, so every
    // row in one createMany would share a timestamp, and a reopened session
    // (GET /sessions/:id/messages orders by createdAt) could show a reply before
    // its prompt. Rows already stored are skipped as duplicates and keep their
    // stamps, so only this turn's new messages take one, each later than the last.
    const now = Date.now()
    // parts/metadata are opaque JSON to us — the AI SDK already validated their
    // shape (safeValidateUIMessages). The cast only bridges the typed UIMessage
    // union to Prisma's JSON input type; it bypasses no checks.
    const row = (message: UIMessage, index: number) => ({
      id: message.id,
      sessionId: input.sessionId,
      createdAt: new Date(now + index),
      role: message.role,
      parts: message.parts as unknown as Prisma.InputJsonValue,
      metadata: message.metadata as Prisma.InputJsonValue | undefined,
    })
    const reply = input.reply
    await prisma.message.createMany({
      data: input.messages.map(row),
      skipDuplicates: true,
    })
    if (reply) {
      // Stamped after everything before it, so it sorts last when new.
      const fresh = row(reply, input.messages.length)
      await prisma.message.upsert({
        where: { id: reply.id },
        create: fresh,
        update: { parts: fresh.parts, metadata: fresh.metadata },
      })
    }
  } catch (err) {
    console.error('chat-store: failed to persist chat', err)
  }
}
