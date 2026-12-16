/**
 * Track A2 — compare each market's state in the database with its state on
 * chain. Read-only and pure: the caller reads both sides. The chain is the
 * truth for settlement; the database is what the app shows and what the
 * sweep plans from.
 *
 *  - `db_ahead`: the database says a market got further than the chain
 *    does (e.g. RESOLVED in the database, FROZEN on chain). The app may be
 *    showing a settlement that never happened. Serious.
 *  - `conflict`: both are terminal but disagree (RESOLVED vs INVALID).
 *    Serious.
 *  - `missing_after_open`: the database says the market traded or settled
 *    but the factory has no market for the id. Serious.
 *  - `db_behind`: the chain got further than the database (a sync lag, or a
 *    raw-key recovery not yet reconciled, D-104). Warning.
 *  - `not_created`: OPEN in the database, absent on chain (creation was
 *    skipped, e.g. no signer). Warning.
 */

export const CHAIN_STATES = ["OPEN", "FROZEN", "RESOLVED", "SETTLED", "INVALID"] as const;
export type MarketStateName = (typeof CHAIN_STATES)[number];

const RANK: Record<MarketStateName, number> = {
  OPEN: 0,
  FROZEN: 1,
  RESOLVED: 2,
  INVALID: 2,
  SETTLED: 3,
};

export type Finding = "db_ahead" | "conflict" | "missing_after_open" | "db_behind" | "not_created";

export const SERIOUS: ReadonlySet<Finding> = new Set([
  "db_ahead",
  "conflict",
  "missing_after_open",
]);

export interface ReconcileInput {
  marketId: string;
  dbState: string;
  /** null when the factory has no market for this id. */
  chainState: MarketStateName | null;
}

export interface ReconcileRow extends ReconcileInput {
  finding: Finding;
}

function asState(s: string): MarketStateName | null {
  return (CHAIN_STATES as readonly string[]).includes(s) ? (s as MarketStateName) : null;
}

/** One finding for a market, or null when the two sides agree. */
export function reconcileMarket(i: ReconcileInput): ReconcileRow | null {
  const db = asState(i.dbState);
  if (i.chainState === null) {
    if (db === "OPEN") return { ...i, finding: "not_created" };
    return { ...i, finding: "missing_after_open" };
  }
  if (db === null) return { ...i, finding: "conflict" };
  if (db === i.chainState) return null;
  // SETTLED follows either terminal state on chain, so INVALID→SETTLED is
  // ordinary progress, not a conflict.
  const terminalPair =
    (db === "RESOLVED" && i.chainState === "INVALID") ||
    (db === "INVALID" && i.chainState === "RESOLVED");
  if (terminalPair) return { ...i, finding: "conflict" };
  return { ...i, finding: RANK[db] > RANK[i.chainState] ? "db_ahead" : "db_behind" };
}

export interface ReconcileReport {
  checked: number;
  agree: number;
  counts: Record<Finding, number>;
  serious: ReconcileRow[];
  warnings: ReconcileRow[];
}

export function reconcile(inputs: readonly ReconcileInput[]): ReconcileReport {
  const counts: Record<Finding, number> = {
    db_ahead: 0,
    conflict: 0,
    missing_after_open: 0,
    db_behind: 0,
    not_created: 0,
  };
  const serious: ReconcileRow[] = [];
  const warnings: ReconcileRow[] = [];
  for (const i of inputs) {
    const row = reconcileMarket(i);
    if (!row) continue;
    counts[row.finding] += 1;
    (SERIOUS.has(row.finding) ? serious : warnings).push(row);
  }
  return {
    checked: inputs.length,
    agree: inputs.length - serious.length - warnings.length,
    counts,
    serious,
    warnings,
  };
}
