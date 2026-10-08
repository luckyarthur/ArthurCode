import { paymentsConfig, polarClient } from "./config";

// Buying and spending credits. The Polar product has a meter-credits benefit
// attached, so Polar grants the units itself the moment a purchase completes —
// this package never grants anything. It only:
//   1. starts a checkout,
//   2. reads the resulting balance, and
//   3. spends units by ingesting meter events.
//
// There are no webhooks: a completed purchase is observed simply by reading the
// balance again (it goes up), which is why nothing here tracks checkout state.
//
// Identity: Polar's `externalCustomerId` is our own user id (the Clerk user id
// used across the app), so no user-mapping table is needed.

// How many credits one purchase grants. Informational — the benefit does the
// granting; this is for display ("$20 → 1000 credits") and for callers that want
// to explain the offer.
export const CREDITS_PER_PURCHASE = 1000;

export interface CreditBalance {
  // Remaining units: credited − consumed.
  balance: number;
  credited: number;
  consumed: number;
}

export interface CreateCreditCheckoutOptions {
  userId: string;
  // Where Polar sends the browser after a successful purchase.
  successUrl?: string;
}

export interface CreditCheckout {
  id: string;
  // The hosted Polar checkout page — open this in the user's browser.
  url: string;
}

// Start a purchase. Returns the hosted checkout to open; the caller decides how
// (the CLI has an openBrowser helper). The customer is keyed by our user id, so
// the credits land on the right account without us creating a Polar customer
// first.
export async function createCreditCheckout(
  opts: CreateCreditCheckoutOptions,
): Promise<CreditCheckout> {
  const { productId } = paymentsConfig();
  const checkout = await polarClient().checkouts.create({
    products: [productId],
    externalCustomerId: opts.userId,
    ...(opts.successUrl ? { successUrl: opts.successUrl } : {}),
  });
  return { id: checkout.id, url: checkout.url };
}

// Read a user's remaining credits. A user who has never purchased has no meter
// on their customer state — that's reported as all zeros rather than an error,
// so "not a customer yet" and "spent everything" look the same to callers.
export async function getCreditBalance(userId: string): Promise<CreditBalance> {
  const { meterId } = paymentsConfig();
  const state = await polarClient().customers.getStateExternal({
    externalId: userId,
  });
  const meter = state.activeMeters.find((m) => m.meterId === meterId);
  if (!meter) return { balance: 0, credited: 0, consumed: 0 };
  return {
    balance: meter.balance,
    credited: meter.creditedUnits,
    consumed: meter.consumedUnits,
  };
}

export interface IngestUsageOptions {
  // Our own user id, used as Polar's external customer id.
  externalCustomerId: string;
  // Credits to spend. Positive; fractions are fine — Polar sums consumption as a
  // decimal (the SDK types consumedUnits as a number but creditedUnits as an
  // int), so a request can cost 0.12 credits while purchases grant whole ones.
  credits: number;
  // Extra context recorded on the event (e.g. which model or session spent it).
  metadata?: Record<string, string | number | boolean>;
}

// Spend credits by ingesting a meter event — Polar decrements the balance from
// the granted units. Validates locally first so an obvious mistake fails here
// rather than becoming a recorded event we can't take back.
export async function ingestUsage(opts: IngestUsageOptions): Promise<void> {
  if (!Number.isFinite(opts.credits) || opts.credits <= 0) {
    throw new Error(
      `ingestUsage: credits must be a positive number (got ${opts.credits}).`,
    );
  }
  const { meterEventName } = paymentsConfig();
  await polarClient().events.ingest({
    events: [
      {
        name: meterEventName,
        externalCustomerId: opts.externalCustomerId,
        metadata: { units: opts.credits, ...opts.metadata },
      },
    ],
  });
}

// Thrown by assertHasCredits when the balance can't cover the request. Carries
// both numbers so a caller (the 402 responder) can tell the user what's needed
// without a second round trip.
export class InsufficientCreditsError extends Error {
  constructor(
    readonly required: number,
    readonly balance: number,
  ) {
    super(`Insufficient credits: need ${required}, have ${balance}.`);
    this.name = "InsufficientCreditsError";
  }
}

export interface AssertHasCreditsOptions {
  externalCustomerId: string;
  // How many credits the pending operation will spend.
  credits: number;
}

// Gate an operation on available credit. Returns the current balance when it
// covers `credits`, throws InsufficientCreditsError otherwise. A user who never
// purchased reads as a zero balance, so they're gated the same as one who spent
// everything.
export async function assertHasCredits(
  opts: AssertHasCreditsOptions,
): Promise<CreditBalance> {
  const balance = await getCreditBalance(opts.externalCustomerId);
  if (balance.balance < opts.credits) {
    throw new InsufficientCreditsError(opts.credits, balance.balance);
  }
  return balance;
}
