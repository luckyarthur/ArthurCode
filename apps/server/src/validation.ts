import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'

// The failure hook for every zValidator in the app:
//   zValidator('json', schema, rejectInvalid)
//
// Without it a failed validation answers with zod's raw error object. With it,
// the request fails as a 400 HTTPException, which app.onError (app.ts) turns
// into the same { error: string } body as every other failure — so the CLI
// reads one field whatever went wrong (apps/cli/src/lib/http-errors.ts).
//
// Typed loosely on purpose: zValidator's result is a union over each schema's
// data, and this only needs `success` and `error`, so one function serves every
// schema without disturbing the inferred types RPC relies on.
export function rejectInvalid(result: { success: boolean; error?: unknown }) {
  if (result.success) return
  const message =
    result.error instanceof z.ZodError
      ? result.error.issues
          .map((issue) =>
            issue.path.length > 0
              ? `${issue.path.join('.')}: ${issue.message}`
              : issue.message,
          )
          .join('; ')
      : 'Invalid request'
  throw new HTTPException(400, { message })
}
