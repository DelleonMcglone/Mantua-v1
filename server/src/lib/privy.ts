import { PrivyClient } from "@privy-io/node";
import { env } from "../env.ts";

let cached: PrivyClient | null = null;

/**
 * Lazily-constructed Privy server client. Uses VITE_PRIVY_APP_ID (the same
 * public ID the client uses) and PRIVY_APP_SECRET (server-only).
 *
 * SEC-015 residual — `@privy-io/node` replaces the deprecated
 * `@privy-io/server-auth` (which pulled zod 3 and an old Solana stack).
 * Token verification is unchanged in substance: ES256, issuer `privy.io`,
 * audience = this app id, expiry enforced; the key comes from the app's JWKS.
 */
export function getPrivyClient(): PrivyClient {
  if (cached) return cached;
  cached = new PrivyClient({ appId: env.PRIVY_APP_ID, appSecret: env.PRIVY_APP_SECRET });
  return cached;
}

/** The two calls the auth middleware makes, as a seam for tests. */
export interface PrivyAuthApi {
  /** Verifies a Privy access token; throws when it is invalid. */
  verifyAccessToken(token: string): Promise<{ user_id: string }>;
  /** The user's linked accounts, in Privy's order. */
  linkedAccounts(userId: string): Promise<{ type: string; address?: unknown }[]>;
}

export const privyAuthApi: PrivyAuthApi = {
  verifyAccessToken: (token) => getPrivyClient().utils().auth().verifyAccessToken(token),
  linkedAccounts: async (userId) => (await getPrivyClient().users()._get(userId)).linked_accounts,
};
