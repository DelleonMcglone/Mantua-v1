/**
 * Task 027 — the pre-trade checks, the same ones live execution will
 * use: the account, the order's own fields, the contract spec (Task 013:
 * complete, tick size, minimum and maximum order, position limit), the
 * market open and not paused (Task 012), the fee rules (Task 016), the
 * paper capital or the contracts held, and for a buy the risk policy
 * (Task 026's `risk_status`) and Task 024's `check_exposure`. Every
 * failing check is returned, not just the first. A sell only reduces a
 * position, so the risk checks do not stop one. Pure.
 */

import type { ContractStatus } from "../venue-data/model.ts";
import { mul, SCALE, ZERO, type Micro } from "../pnl/dec.ts";
import { walk, type ExactBook } from "./book.ts";
import { simulatedFee, type FeeRules } from "./fees.ts";
import { emptyImpact } from "./impact.ts";
import type { Mode, OrderRequest } from "./types.ts";

export interface PreTradeContext {
  t: number;
  mode: Mode;
  account: {
    mode: Mode;
    archived: boolean;
    cash: Micro;
    reserved: Micro;
    held: Micro;
    selling: Micro;
    /** Contracts of this contract that working buys can still add. */
    buying: Micro;
  } | null;
  spec: {
    complete: boolean;
    missing: readonly string[];
    tickSize: Micro | null;
    minOrder: Micro | null;
    maxOrder: Micro | null;
    positionLimit: Micro | null;
  } | null;
  status: ContractStatus | null;
  book: ExactBook | null;
  fees: FeeRules;
  /** Responses on in Task 026's risk status; null when it could not be read. */
  risk: { response: string; because: string }[] | null;
  exposure: {
    ok: boolean;
    reasons: readonly string[];
    /** Dollars that buy orders not yet filled already take of the limits. */
    outstandingUsd?: number;
  } | null;
  /** Task 028: whether the order needs a confirmed preview, and why it does not have a valid one. */
  preview: { required: boolean; reasons: readonly string[] };
}

export interface CheckResult {
  ok: boolean;
  reasons: string[];
  warnings: string[];
  /** Paper capital a buy holds back while it works. */
  reserve: Micro;
}

/** @param o the order @param c what is known at placement */
export function preTradeChecks(o: OrderRequest, c: PreTradeContext): CheckResult {
  const r: string[] = [];
  const w: string[] = [];
  const need = (ok: boolean, why: string) => (ok ? undefined : r.push(why));
  const a = c.account;
  need(a !== null, "unknown paper account");
  need(!a?.archived, "the paper account is archived (reset): orders go to its replacement");
  need(
    a === null || a.mode === c.mode,
    `the account is a ${a?.mode ?? "?"} account, not ${c.mode}`,
  );
  if (c.preview.required) r.push(...c.preview.reasons);
  need(o.quantity > ZERO, "the quantity must be positive");
  if (o.kind === "market") {
    need(o.limitPrice === null, "a market order has no limit price");
    need(o.tif === "IOC" || o.tif === "FOK", "a market order is IOC or FOK");
  } else {
    need(o.limitPrice !== null, "a limit order needs a limit price");
    need(o.tif !== "FOK", "a limit order is IOC, GTC or GTD");
  }
  need(o.tif !== "GTD" || (o.expiresAt !== null && o.expiresAt > c.t), "GTD needs a future expiry");
  const s = c.spec;
  need(s !== null, "no contract spec in force");
  if (s && !s.complete) r.push(`contract spec incomplete: ${s.missing.join(", ")}`);
  need(c.status === "open", `market not open (${c.status ?? "no status"})`);
  need(s?.tickSize != null, "tick size unknown");
  const tick = s?.tickSize ?? null;
  const lp = o.limitPrice;
  if (tick !== null && tick > ZERO && lp !== null) {
    need(lp % tick === ZERO, "the limit price is not on the tick size");
    need(lp >= tick && lp <= SCALE - tick, "the limit price is outside the tradable range");
  }
  need(s?.minOrder != null, "minimum order unknown");
  if (s?.minOrder != null) need(o.quantity >= s.minOrder, "below the venue's minimum order");
  if (s?.maxOrder != null) need(o.quantity <= s.maxOrder, "above the venue's maximum order");
  if (!c.fees.ok) r.push(`fee rules: ${c.fees.reason}`);
  let reserve = ZERO;
  if (o.side === "sell") {
    need(
      a === null || a.held - a.selling >= o.quantity,
      "sells more than the account holds (no short sales)",
    );
  } else {
    if (s?.positionLimit != null && a)
      need(a.held + a.buying + o.quantity <= s.positionLimit, "above the venue's position limit");
    reserve = buyReserve(o, c);
    if (a) need(reserve <= a.cash - a.reserved, "not enough paper capital");
    if (c.risk === null) r.push("risk status unavailable");
    for (const x of c.risk ?? [])
      if (x.response === "stop_actionable") r.push(`risk policy: ${x.because}`);
      else w.push(`risk policy ${x.response}: ${x.because}`);
    if (c.exposure === null) r.push("check_exposure unavailable");
    else for (const why of c.exposure.reasons) r.push(`check_exposure: ${why}`);
    const waiting = c.exposure?.outstandingUsd ?? 0;
    if (waiting > 0)
      w.push(
        `buy orders not yet filled count against the limits: ${waiting.toFixed(2)} dollars across the paper accounts`,
      );
  }
  if (o.kind === "market" && c.book === null) r.push("no order book to price a market order");
  return { ok: r.length === 0, reasons: r, warnings: w, reserve };
}

/** What a buy can cost at most: at its limit, or walking the book now, with the taker fee. */
export function buyReserve(
  o: OrderRequest,
  c: Pick<PreTradeContext, "fees" | "book" | "t">,
): Micro {
  const fee = (q: Micro, p: Micro) =>
    c.fees.ok ? simulatedFee(c.fees.params, q, p, "taker") : ZERO;
  if (o.limitPrice !== null) return mul(o.quantity, o.limitPrice) + fee(o.quantity, o.limitPrice);
  if (!c.book) return ZERO;
  return walk(c.book, "buy", o.quantity, null, emptyImpact(0), o.contractId, c.t).reduce(
    (s, x) => s + mul(x.quantity, x.price) + fee(x.quantity, x.price),
    ZERO,
  );
}
