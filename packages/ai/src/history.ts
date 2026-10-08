import { isTextUIPart, isToolUIPart, type UIMessage } from "ai";
import { readMessageMetadata } from "./metadata";

// "@arthurcode/ai/history" — shared by the server (what goes back to the model,
// what's worth saving) and the CLI (what an interrupted reply leaves behind), so
// both apply one definition of "a reply with content".

// The conversation as the model should see it, from the conversation as the
// user sees it. Two kinds of message stay on screen but never go back to the
// model:
//   - a failed reply (metadata.error): the failure is a record for the user,
//     not context — and its partial content may be malformed.
//   - an assistant message with nothing to say: no text and no tool call. That's
//     a reply interrupted before its first token, or one that only got as far
//     as reasoning. Providers reject an empty assistant turn mid-conversation,
//     and partial reasoning carries no signature to replay.
export function historyForModel(messages: UIMessage[]): UIMessage[] {
  return messages.filter((message) => {
    if (readMessageMetadata(message.metadata).error) return false;
    if (message.role !== "assistant") return true;
    return message.parts.some(
      (part) =>
        (isTextUIPart(part) && part.text.trim().length > 0) ||
        isToolUIPart(part),
    );
  });
}

// Whether a reply has anything worth keeping — the same test, for deciding
// whether an interrupted reply is saved at all.
export function hasContent(message: UIMessage): boolean {
  return historyForModel([message]).length > 0;
}
