/**
 * Task 024 — one open position as exposure sees it: where its capital
 * sits (venue, account, game, team, week, contract type), what decision
 * it came from (Task 020 call, signal version, Task 021 thesis), what it
 * depends on (settlement source, the Task 009 factors behind its edge)
 * and what it pays in each outcome. Read-only: nothing here places an
 * order or rebalances.
 */

export interface ExposurePosition {
  accountId: string;
  venue: string;
  contractId: string;
  gameId: string;
  /** The team the position pays on, and the other team of the game. */
  teamKey: string;
  opponentKey: string;
  paysOnHome: boolean;
  /** The NFL week of the game (a label such as "2026 week 12"). */
  week: string;
  kickoffMs: number | null;
  contractType: string;
  /** The Task 020 call type and signal version of the opening trade; "none" when not linked. */
  callType: string;
  signal: string;
  /** The Task 021 thesis version linked to the opening trade; "none" when not linked. */
  thesis: string;
  /** What settles the contract (Task 013). */
  settlementSource: string;
  /** The share of the position's edge on each Task 009 factor at the trade; null when not attributed. */
  factors: { factor: string; share: number }[] | null;
  contracts: number;
  /** Dollars paid, fees included. */
  cost: number;
  /** Exit value (Task 022); null when there is no value at all. */
  exitValue: number | null;
  /** Whether the mark behind the exit value is stale. */
  stale: boolean;
  /** Whether the market has closed and awaits settlement. */
  pending: boolean;
  /** What one contract pays on a tie, and what a void refunds per contract. */
  tiePayout: number;
  voidRefund: number;
  openedAt: number;
}

export const ALLOCATION_KEYS = [
  "venue",
  "account",
  "game",
  "team",
  "week",
  "contractType",
  "callType",
  "signal",
  "thesis",
  "settlementSource",
] as const;
export type AllocationKey = (typeof ALLOCATION_KEYS)[number];

/** The value of a position under an allocation key. */
export function keyOf(p: ExposurePosition, key: AllocationKey): string {
  if (key === "account") return p.accountId;
  if (key === "game") return p.gameId;
  if (key === "team") return p.teamKey;
  return p[key];
}
export const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;
export const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
