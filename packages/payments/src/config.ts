import { Polar } from "@polar-sh/sdk";

// Environment-driven setup for the Polar integration. Everything the package
// needs is read here and validated once, so a missing variable fails with one
// clear message naming it rather than a confusing SDK error deeper in a call
// (same approach as the CLI's oauthConfig()).
//
// API tokens NEVER live in code or git — they come from the environment; see
// packages/payments/.env.example for the full list.

export interface PaymentsConfig {
  accessToken: string;
  // The $20 / 1000-credit product the checkout sells.
  productId: string;
  // The meter that holds those credits; used to pick the right entry out of the
  // customer's active meters when reading a balance.
  meterId: string;
  // The event name the meter filters on. Consuming credits means ingesting an
  // event by this name, so it has to match the meter's configuration — config,
  // not a hardcoded string.
  meterEventName: string;
  // Which Polar environment to talk to. Defaults to sandbox so local work can
  // never charge a real card.
  server: "sandbox" | "production";
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set — see packages/payments/.env.example for the required Polar configuration.`,
    );
  }
  return value;
}

export function paymentsConfig(): PaymentsConfig {
  const server = process.env.POLAR_SERVER ?? "sandbox";
  if (server !== "sandbox" && server !== "production") {
    throw new Error(
      `POLAR_SERVER must be "sandbox" or "production" (got "${server}").`,
    );
  }
  return {
    accessToken: required("POLAR_ACCESS_TOKEN"),
    productId: required("POLAR_PRODUCT_ID"),
    meterId: required("POLAR_METER_ID"),
    meterEventName: required("POLAR_METER_EVENT_NAME"),
    server,
  };
}

// One client per process — constructing a Polar instance per call would rebuild
// its HTTP plumbing every time (same reasoning as the shared Prisma client in
// @arthurcode/database). Created lazily so merely importing this package doesn't
// require the environment to be configured.
let client: Polar | null = null;

export function polarClient(): Polar {
  if (!client) {
    const { accessToken, server } = paymentsConfig();
    client = new Polar({ accessToken, server });
  }
  return client;
}
