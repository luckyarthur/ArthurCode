import { z } from 'zod'

// `POST /api/billing/checkout` body. `successUrl` is optional — where Polar sends
// the browser after a successful purchase. Validated as a URL so a malformed
// value fails at the edge rather than inside the Polar call.
export const checkoutSchema = z.object({
  successUrl: z.url().optional(),
})
