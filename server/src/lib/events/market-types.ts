/**
 * Task 031 — the market stream's shapes (Task 012 top of book, trades and
 * venue incidents per contract) and the small helpers the market detector
 * uses. Pure.
 */

export interface BookPoint {
  ms: number;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
}
export interface ContractFeed {
  contractId: string;
  venue: string;
  gameId: string;
  teamKey: string;
  /** True when YES on this contract is the home team winning. */
  home: boolean;
  books: BookPoint[];
  trades: { ms: number; size: number }[];
}
export interface Incident {
  ms: number;
  venue: string;
  contractId: string | null;
  kind: string;
}

export const median = (xs: number[]): number | null => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] ?? null) : null;
};
export const mid = (p: BookPoint): number | null =>
  p.bid !== null && p.ask !== null ? (p.bid + p.ask) / 2 : null;
export const r4 = (x: number): number => Math.round(x * 10_000) / 10_000;
