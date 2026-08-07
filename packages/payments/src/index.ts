// Public surface of @arthurcode/payments. Only the credit operations are
// exported — the Polar client and config stay internal, so callers depend on
// "buy / read / spend credits" rather than on Polar itself, and the provider
// could be swapped without touching them.
//
// Server-side only: this talks to Polar with an organization access token, so
// it must never be imported by the CLI. The CLI reaches billing through the
// server's /api/billing routes.
export {
  CREDITS_PER_PURCHASE,
  createCreditCheckout,
  getCreditBalance,
  assertHasCredits,
  ingestUsage,
  InsufficientCreditsError,
  type CreditBalance,
  type CreditCheckout,
  type CreateCreditCheckoutOptions,
  type AssertHasCreditsOptions,
  type IngestUsageOptions,
} from "./credits";
