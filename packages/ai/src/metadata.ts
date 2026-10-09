import { z } from "zod";

// What the server stamps on each assistant message (routes/sessions, via
// messageMetadata and onFinish) and stores with it, and what the CLI reads back
// to label the reply (BotMessage). One schema, so the two sides can't drift.
// A user message carries modelId and modeId too — what it was sent under, set
// by the CLI when sending — so it can be drawn in its mode's colour.
//
// Every field is optional: a reply saved before a field existed simply lacks
// it, and a reply still streaming has only what's arrived so far.
export const messageMetadataSchema = z.object({
  // The model and mode that produced the reply, stamped when it starts.
  modelId: z.string().optional(),
  modeId: z.string().optional(),
  // Model time across the whole reply, stamped when it finishes. A reply that
  // calls tools spans several requests; each adds its own time.
  durationMs: z.number().optional(),
  // The user stopped the reply (Esc, or sending again) before it finished.
  interrupted: z.boolean().optional(),
  // The turn failed, and why — so a reopened session shows the failure rather
  // than a gap. A failed reply is never sent back to the model as context.
  error: z.string().optional(),
});

export type MessageMetadata = z.infer<typeof messageMetadataSchema>;

// Metadata is untyped on a UIMessage; read it through the schema. Anything that
// doesn't parse reads as empty rather than throwing.
export function readMessageMetadata(metadata: unknown): MessageMetadata {
  const parsed = messageMetadataSchema.safeParse(metadata);
  return parsed.success ? parsed.data : {};
}
