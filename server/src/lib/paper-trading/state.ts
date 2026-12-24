/**
 * Task 027 — what the fill engine knows while it runs: each contract's
 * last stored book and status, the feed's last heartbeat, own impact,
 * each account's paper cash and holdings, and the fills and state changes
 * so far. Staleness is Task 012's rule (`executableView`): no book, a
 * heartbeat older than the venue's threshold, or a heartbeat that lists
 * the contract as stale. Applying a fill updates cash, holdings, impact
 * and the order together. Pure.
 */

import { executableView } from "../venue-data/executable-view.ts";
import type { ContractStatus, VenueId } from "../venue-data/model.ts";
import { mul, ZERO, type Micro } from "../pnl/dec.ts";
import type { ExactBook } from "./book.ts";
import { simulatedFee, type FeeRules } from "./fees.ts";
import { claim, take, type Impact } from "./impact.ts";
import { afterFill } from "./lifecycle.ts";
import type { SimSettings } from "./settings.ts";
import type { FillRule, SimFill, Transition, WorkingOrder } from "./types.ts";

export interface StoredBook {
  receivedAt: number;
  venueTs: number;
  hash: string | null;
  source: string;
  bids: [string, string][];
  asks: [string, string][];
  book: ExactBook;
}
export interface MarketState {
  book: StoredBook | null;
  status: ContractStatus | null;
}

export interface EngineState {
  venue: VenueId;
  /** The settings in force for the run (own impact's window comes from these). */
  settings: SimSettings;
  /** Each order keeps the settings version it was placed under. */
  versions?: ReadonlyMap<number, SimSettings>;
  staleMs: number;
  impact: Impact;
  fees: (contractId: string, t: number) => FeeRules;
  tick: (contractId: string) => Micro | null;
  cash: Map<string, Micro>;
  /** Contracts held, keyed `accountId|contractId`. */
  held: Map<string, Micro>;
  markets: Map<string, MarketState>;
  heartbeat: { at: number; staleContractIds: string[] } | null;
  fills: SimFill[];
  transitions: Transition[];
  /** Orders whose taker part is done and that now rest at their limit. */
  rests: { orderId: string; at: number; queueAhead: Micro }[];
}

/** The settings an order was placed under. */
export const cfg = (s: EngineState, o: { settingsVersion: number }): SimSettings =>
  s.versions?.get(o.settingsVersion) ?? s.settings;

export const heldKey = (accountId: string, contractId: string): string =>
  `${accountId}|${contractId}`;

/** @returns why the contract's book cannot be used at t; empty when it can */
export function staleReasons(s: EngineState, contractId: string, t: number): string[] {
  const b = s.markets.get(contractId)?.book ?? null;
  const v = executableView(
    { contractId, venue: s.venue, book: b, top: null, heartbeat: s.heartbeat },
    "buy",
    1,
    t,
    s.staleMs,
  );
  return v.staleReasons;
}

export interface FillSpec {
  at: number;
  price: Micro;
  quantity: Micro;
  liquidity: "taker" | "maker";
  rule: FillRule;
  /** The book level the fill took depth from (own impact), when it took any. */
  took: { side: "ask" | "bid"; price: Micro } | null;
  tradeId: number | null;
  bookReceivedAt: number | null;
}

/**
 * Record one fill: the fee, the order's progress, cash, holdings and own impact.
 * @returns false (and nothing recorded) when the fee rules cannot be read at the fill
 */
export function applyFill(s: EngineState, o: WorkingOrder, f: FillSpec): boolean {
  const rules = s.fees(o.contractId, f.at);
  if (!rules.ok) return false;
  const fee = simulatedFee(rules.params, f.quantity, f.price, f.liquidity);
  const cash = mul(f.quantity, f.price);
  const k = heldKey(o.accountId, o.contractId);
  const sign = o.side === "buy" ? -1n : 1n;
  s.cash.set(o.accountId, (s.cash.get(o.accountId) ?? ZERO) + sign * cash - fee);
  s.held.set(k, (s.held.get(k) ?? ZERO) - sign * f.quantity);
  if (f.took)
    take(s.impact, { contractId: o.contractId, ...f.took, quantity: f.quantity, at: f.at });
  if (f.tradeId !== null) claim(s.impact, f.tradeId, f.quantity);
  o.filled += f.quantity;
  if (o.budget != null) o.budget -= cash + fee;
  s.fills.push({
    orderId: o.id,
    accountId: o.accountId,
    contractId: o.contractId,
    side: o.side,
    at: f.at,
    price: f.price,
    quantity: f.quantity,
    liquidity: f.liquidity,
    rule: f.rule,
    fee,
    feeVersion: rules.version,
    bookReceivedAt: f.bookReceivedAt,
    tradeId: f.tradeId,
    took: f.took,
  });
  s.transitions.push(
    afterFill(o, f.at, `simulated ${f.liquidity} fill (${f.rule.replaceAll("_", " ")})`),
  );
  return true;
}
