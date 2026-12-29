/** The rules of an account deletion, with no database or network in them. */

/** Days between asking and deleting, in which the person can change their mind. */
export const GRACE_DAYS = 14;

/**
 * Hours between deleting the login and erasing the records. An access token
 * outlives its login by up to an hour, and a request made with one would
 * recreate the account; a full day also closes the day's spending ledger.
 */
export const SETTLE_HOURS = 25;

/** What a wallet may still hold: the cents a withdrawal leaves behind as gas. */
export const DUST_USD = 0.1;

export const BLOCKERS = {
  funds:
    "Withdraw the funds in your Mantua wallet and your agent's wallet, on every network you used.",
  positions: "Sell or redeem your open positions.",
  pending: "Wait for your agent's pending transaction to finish.",
  jobs: "Your agent has paid into a job that is not finished. Settle it first, or email us.",
  institution:
    "You belong to an institution, or your agent's wallet does. Ask its owner to remove you, or email us.",
  old_wallet: "Your agent has a wallet on a network we no longer use. Email us to check it first.",
  review: "Your account is under an eligibility review. Email us to have it deleted.",
  unreadable: "We could not check your wallets. Try again in a few minutes.",
} as const;
export type Blocker = keyof typeof BLOCKERS;

export interface Holdings {
  /** USD value of everything in the wallets Mantua's login or agent controls. */
  fundsUsd: number;
  /** Outcome tokens that can still pay out. */
  openPositions: number;
  /** Agent jobs with money still in escrow. */
  openJobs: number;
}

export interface Standing {
  /** Null when the chain could not be read. Never treated as empty. */
  holdings: Holdings | null;
  pendingExecutions: number;
  /** A member, or holding a wallet that is still the institution's. */
  institutionMember: boolean;
  /** An agent wallet on a network the balance checks do not read. */
  unreadNetwork: boolean;
  underReview: boolean;
}

/** @returns what stops this account being deleted now; empty when nothing does */
export function blockersFor(s: Standing): Blocker[] {
  const out: Blocker[] = [];
  if (s.underReview) out.push("review");
  if (s.institutionMember) out.push("institution");
  if (s.unreadNetwork) out.push("old_wallet");
  if (s.holdings === null) out.push("unreadable");
  else {
    if (s.holdings.fundsUsd > DUST_USD) out.push("funds");
    if (s.holdings.openPositions > 0) out.push("positions");
    if (s.holdings.openJobs > 0) out.push("jobs");
  }
  if (s.pendingExecutions > 0) out.push("pending");
  return out;
}
