import { z } from "zod";

// The server answers every failure with { error: string } — app.onError, the
// request validators, and the auth and credit gates all use that shape — so one
// reader turns any failed response into a message fit for a toast.

const errorBodySchema = z.object({ error: z.string().min(1) });

// Anything response-shaped: a fetch Response or a Hono RPC ClientResponse.
interface FailedResponse {
  status: number;
  statusText: string;
  json(): Promise<unknown>;
}

// A failed chat turn. The AI SDK's transport reports a failed response by
// throwing with the body as the message — for our server, the { error } JSON —
// so read the message back out of it. Anything else (a network failure, a
// proxy's page) is shown as it is.
export function chatErrorMessage(error: Error): string {
  try {
    const parsed = errorBodySchema.safeParse(JSON.parse(error.message));
    if (parsed.success) return parsed.data.error;
  } catch {
    // Not JSON — fall through.
  }
  return error.message;
}

export async function getErrorMessage(res: FailedResponse): Promise<string> {
  try {
    const parsed = errorBodySchema.safeParse(await res.json());
    if (parsed.success) return parsed.data.error;
  } catch {
    // Not JSON (a proxy's error page, an empty body) — fall through.
  }
  return res.statusText || `Request failed with status ${res.status}`;
}
