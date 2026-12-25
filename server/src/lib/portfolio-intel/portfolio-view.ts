/**
 * PORT-02 — one reconciled view of a portfolio, for one account type.
 *
 *   equity  =  available  +  locked in resting orders
 *            +  open positions (at value)  +  pending settlement (at value)
 *            +  unreconciled
 *
 * The parts are added in exact millionths of a dollar, so they sum to the
 * equity exactly; `unreconciled` is whatever the balances themselves leave
 * unexplained (cash that is not available + locked), shown and never
 * spread over the other parts. The view also ties its figures to the
 * ledger's balances and, when given, to the `PortfolioState` sizing reads
 * (`sizing/portfolio.ts`), and lists every difference.
 *
 * A position is valued at its current exit value; at its last good exit
 * value when the mark is stale; at cost when there is no mark at all. Each
 * basis is totalled apart and every stale or missing mark is listed.
 * A mark is used only for the position it was built for: the same
 * contract and the same quantity. A mark keyed by account and contract
 * (`markKey`) is preferred to one keyed by contract alone; a mark for
 * another quantity is not used, and the position is valued at cost and
 * the view is not reconciled.
 *
 * An account given twice makes the view refuse. A position with a
 * negative or unreadable quantity is left out, listed in the warnings,
 * and the view is not reconciled.
 * An account replaced by a reset (`ledger/archived.ts`) is no part of
 * equity: its cash is left out, its positions are listed and valued, and
 * their value is taken off again as a part of its own.
 * Fees are a memo: they are already inside cash and inside cost.
 *
 * Paper and live are never combined: a balance or a position of the other
 * account type makes the view refuse, with the reason. Pure.
 */

import type { Balances } from "../ledger/balances.ts";
import { markKey, riskValue, type Mark } from "../ledger/mark.ts";
import type { AccountType, LedgerEvent, LedgerPosition } from "../ledger/types.ts";
import { micro, num, type Micro } from "../pnl/dec.ts";
import type { PortfolioState } from "../sizing/portfolio.ts";
import { cmp } from "./types.ts";

export type ValueBasis = "current exit value" | "last good exit value (stale)" | "cost (no mark)";
export type Liquidity = "exitable now" | "partly exitable" | "not exitable now";

export interface ViewInput {
  accountType: AccountType;
  asOf: number;
  /** The ledger's balances of the accounts in view (Task 022). */
  balances: readonly Balances[];
  /** Their held positions (Task 022). */
  positions: readonly LedgerPosition[];
  /**
   * Each position's mark, by `markKey(accountId, contractId)` (as `marksAt` returns them) or
   * by contract. A mark is used only when its contract and quantity are the position's.
   */
  marks?: ReadonlyMap<string, Mark>;
  /** The ledger events, for the fee memo. */
  events?: readonly LedgerEvent[];
  /** The state sizing reads, to tie out against. */
  state?: PortfolioState | null;
  /** How far two dollar figures computed by different routes may differ and still tie (default one cent). */
  toleranceUsd?: number;
}

export interface ViewPosition {
  accountId: string;
  venue: string;
  contractId: string;
  status: "open" | "pending settlement";
  quantity: number;
  costUsd: number;
  valueUsd: number;
  unrealizedUsd: number;
  basis: ValueBasis;
  staleMark: boolean;
  /** When the value was read; null when it is the cost. */
  markAt: number | null;
  markAgeMs: number | null;
  staleReasons: string[];
  liquidity: Liquidity;
}

export interface PortfolioView {
  ok: true;
  accountType: AccountType;
  /** True for paper accounts: nothing in the view is real money. */
  simulated: boolean;
  asOf: number;
  accounts: string[];
  equityUsd: number;
  /** The parts of equity; they sum to it exactly. */
  parts: { name: string; usd: number }[];
  partsSumExactly: boolean;
  cashUsd: number;
  availableUsd: number;
  lockedInOrdersUsd: number;
  /** Capital that cannot be redeployed now: resting orders, open positions and pending settlement, at cost. */
  lockedCapitalUsd: number;
  open: { positions: number; costUsd: number; valueUsd: number; unrealizedUsd: number };
  pendingSettlement: { positions: number; costUsd: number; valueUsd: number };
  /** Position value by how it was read; sums to the value of all positions. */
  byBasis: { basis: ValueBasis; positions: number; valueUsd: number }[];
  /** Position value by whether it could be sold now; sums to the value of all positions. */
  byLiquidity: { liquidity: Liquidity; positions: number; valueUsd: number }[];
  staleMarks: { accountId: string; contractId: string; basis: ValueBasis; valueUsd: number }[];
  /** The share of equity resting on a stale or missing mark. */
  staleShareOfEquity: number;
  /** Fees are inside cash and cost already: shown for information, never subtracted again. */
  fees: { paidUsd: number; estimatedEvents: number } | null;
  positions: ViewPosition[];
  /** Each figure reached by two routes. */
  checks: { name: string; viewUsd: number; otherUsd: number; differenceUsd: number; ok: boolean }[];
  reconciled: boolean;
  warnings: string[];
}

export type ViewResult = PortfolioView | { ok: false; reason: string };

const BASES: readonly ValueBasis[] = [
  "current exit value",
  "last good exit value (stale)",
  "cost (no mark)",
];
const LIQUIDITY: readonly Liquidity[] = ["exitable now", "partly exitable", "not exitable now"];
const total = (xs: readonly Micro[]): Micro => xs.reduce((a, x) => a + x, 0n);

export { markKey };

/** @param i the balances, positions and marks of one account type */
export function buildPortfolioView(i: ViewInput): ViewResult {
  const other = i.balances.find((b) => b.accountType !== i.accountType);
  if (other)
    return {
      ok: false,
      reason: `${other.accountId} is a ${other.accountType} account: paper and live are never combined in one view`,
    };
  const rate = new Map<string, number>();
  for (const b of i.balances) {
    if (rate.has(b.accountId))
      return {
        ok: false,
        reason: `${b.accountId} was given twice: its balance would be counted twice, so no view is built`,
      };
    if (b.usdRate === null)
      return {
        ok: false,
        reason: `no dollar rate for ${b.currency} (${b.accountId}): a partial dollar total is not shown`,
      };
    rate.set(b.accountId, b.usdRate.usd);
  }
  const held = i.positions.filter((p) => p.quantity > 0);
  // zero is a closed position; anything else that is not positive is a ledger that cannot be read
  const unreadable = i.positions.filter((p) => !(p.quantity >= 0));
  const stray = held.find((p) => !rate.has(p.accountId));
  if (stray)
    return {
      ok: false,
      reason: `a position on ${stray.accountId} was given without that account's ${i.accountType} balance: positions of another account are never added to this view`,
    };
  const odd = held.find((p) => p.status !== "open" && p.status !== "pending settlement");
  if (odd)
    return {
      ok: false,
      reason: `${odd.contractId} is ${odd.status} but still holds ${String(odd.quantity)} contracts: the ledger is inconsistent, so no view is built`,
    };

  const rows = held
    .map((p) => {
      const r = rate.get(p.accountId) ?? 1;
      const given = i.marks?.get(markKey(p.accountId, p.contractId)) ?? i.marks?.get(p.contractId);
      // a mark values the quantity it was built for: one built for another position is not this one's
      const mismatched =
        given !== undefined && (given.contractId !== p.contractId || given.quantity !== p.quantity);
      const m = mismatched ? undefined : given;
      const v = m ? riskValue(m) : null;
      const cost = micro(p.costBasis * r);
      const basis: ValueBasis =
        !v || v.value === null
          ? "cost (no mark)"
          : v.stale
            ? "last good exit value (stale)"
            : "current exit value";
      const value = !v || v.value === null ? cost : micro(v.value * r);
      const liquidity: Liquidity =
        basis !== "current exit value" || p.status !== "open"
          ? "not exitable now"
          : m?.current?.exitComplete
            ? "exitable now"
            : "partly exitable";
      return { p, m, v, cost, value, basis, liquidity, mismatched };
    })
    .sort((a, b) => cmp(a.p.accountId, b.p.accountId) || cmp(a.p.contractId, b.p.contractId));
  const open = rows.filter((x) => x.p.status === "open");
  const pending = rows.filter((x) => x.p.status === "pending settlement");

  const archived = new Set(i.balances.filter((b) => b.archived).map((b) => b.accountId));
  const active = i.balances.filter((b) => !b.archived);
  const cash = total(active.map((b) => micro(b.cashUsd)));
  const available = total(active.map((b) => micro(b.availableUsd)));
  const lockedOrders = total(
    active.map((b) => micro(b.lockedInOrders * (rate.get(b.accountId) ?? 1))),
  );
  const openValue = total(open.map((x) => x.value));
  const pendingValue = total(pending.map((x) => x.value));
  const openCost = total(open.map((x) => x.cost));
  const pendingCost = total(pending.map((x) => x.cost));
  const unreconciled = cash - available - lockedOrders;
  const outside = rows.filter((x) => archived.has(x.p.accountId));
  const outsideValue = total(outside.map((x) => x.value));
  const equity = cash + openValue + pendingValue - outsideValue;
  const parts: { name: string; micro: Micro }[] = [
    { name: "available", micro: available },
    { name: "locked in resting orders", micro: lockedOrders },
    { name: "open positions (at value)", micro: openValue },
    { name: "pending settlement (at value)", micro: pendingValue },
    ...(outside.length > 0
      ? [{ name: "less positions of archived accounts (not capital)", micro: -outsideValue }]
      : []),
    { name: "unreconciled", micro: unreconciled },
  ];

  const tol = micro(i.toleranceUsd ?? 0.01);
  const check = (name: string, view: Micro, otherUsd: number) => {
    const o = micro(otherUsd);
    const d = view - o;
    return {
      name,
      viewUsd: num(view),
      otherUsd: num(o),
      differenceUsd: num(d),
      ok: (d < 0n ? -d : d) <= tol,
    };
  };
  const checks = [
    check(
      "open positions at cost against the balances' locked in positions",
      openCost,
      i.balances.reduce((a, b) => a + b.lockedInPositions * (rate.get(b.accountId) ?? 1), 0),
    ),
    check(
      "pending settlement at cost against the balances' pending settlement",
      pendingCost,
      i.balances.reduce((a, b) => a + b.pendingSettlement * (rate.get(b.accountId) ?? 1), 0),
    ),
    ...(i.state
      ? [
          check("equity against the sizing state's capital", equity, i.state.capitalUsd()),
          check(
            "available against the sizing state's available",
            available,
            i.state.availableUsd(),
          ),
          check(
            "positions at cost against the sizing state's exposure",
            openCost + pendingCost,
            i.state.exposureUsd(),
          ),
        ]
      : []),
  ];

  const fees = i.events
    ? i.events
        .filter((e) => e.type === "fee" && rate.has(e.accountId))
        .reduce(
          (a, e) => ({
            paid: a.paid + micro(-e.amount * (rate.get(e.accountId) ?? 1)),
            estimated: a.estimated + (e.estimated ? 1 : 0),
          }),
          { paid: 0n, estimated: 0 },
        )
    : null;
  const stale = rows.filter((x) => x.basis !== "current exit value");
  const staleValue = total(stale.map((x) => x.value));
  const staleInEquity = total(
    stale.filter((x) => !archived.has(x.p.accountId)).map((x) => x.value),
  );
  const inconsistent = held.filter((p) => p.inconsistent);
  const mismatched = rows.filter((x) => x.mismatched);
  const reconciled =
    unreconciled === 0n &&
    checks.every((c) => c.ok) &&
    mismatched.length === 0 &&
    unreadable.length === 0;
  return {
    ok: true,
    accountType: i.accountType,
    simulated: i.accountType === "paper",
    asOf: i.asOf,
    accounts: i.balances.map((b) => b.accountId).sort(),
    equityUsd: num(equity),
    parts: parts.map((x) => ({ name: x.name, usd: num(x.micro) })),
    partsSumExactly: total(parts.map((x) => x.micro)) === equity,
    cashUsd: num(cash),
    availableUsd: num(available),
    lockedInOrdersUsd: num(lockedOrders),
    lockedCapitalUsd: num(
      lockedOrders + openCost + pendingCost - total(outside.map((x) => x.cost)),
    ),
    open: {
      positions: open.length,
      costUsd: num(openCost),
      valueUsd: num(openValue),
      unrealizedUsd: num(openValue - openCost),
    },
    pendingSettlement: {
      positions: pending.length,
      costUsd: num(pendingCost),
      valueUsd: num(pendingValue),
    },
    byBasis: BASES.map((basis) => {
      const mine = rows.filter((x) => x.basis === basis);
      return { basis, positions: mine.length, valueUsd: num(total(mine.map((x) => x.value))) };
    }),
    byLiquidity: LIQUIDITY.map((liquidity) => {
      const mine = rows.filter((x) => x.liquidity === liquidity);
      return { liquidity, positions: mine.length, valueUsd: num(total(mine.map((x) => x.value))) };
    }),
    staleMarks: stale.map((x) => ({
      accountId: x.p.accountId,
      contractId: x.p.contractId,
      basis: x.basis,
      valueUsd: num(x.value),
    })),
    staleShareOfEquity:
      equity > 0n ? Math.round((Number(staleInEquity) / Number(equity)) * 10_000) / 10_000 : 0,
    fees: fees ? { paidUsd: num(fees.paid), estimatedEvents: fees.estimated } : null,
    positions: rows.map((x) => ({
      accountId: x.p.accountId,
      venue: x.p.venue,
      contractId: x.p.contractId,
      status: x.p.status === "open" ? "open" : "pending settlement",
      quantity: x.p.quantity,
      costUsd: num(x.cost),
      valueUsd: num(x.value),
      unrealizedUsd: num(x.value - x.cost),
      basis: x.basis,
      staleMark: x.basis !== "current exit value",
      markAt: x.basis === "cost (no mark)" ? null : (x.v?.at ?? null),
      markAgeMs:
        x.basis === "cost (no mark)" || x.v?.at === null || x.v?.at === undefined
          ? null
          : i.asOf - x.v.at,
      staleReasons:
        x.m?.staleReasons ??
        (x.mismatched
          ? ["the mark given was built for another quantity or contract"]
          : ["no mark"]),
      liquidity: x.liquidity,
    })),
    checks,
    reconciled,
    warnings: [
      ...(unreconciled !== 0n
        ? [
            `cash differs from available + locked in resting orders by ${String(num(unreconciled))} dollars: shown as unreconciled`,
          ]
        : []),
      ...checks
        .filter((c) => !c.ok)
        .map((c) => `${c.name}: differs by ${String(c.differenceUsd)} dollars`),
      ...(mismatched.length > 0
        ? [
            `${String(mismatched.length)} position(s) were given a mark built for another quantity or contract (${mismatched.map((x) => `${x.p.accountId}: ${x.p.contractId}`).join(", ")}): the mark is not used, the position is valued at cost, and the view is not reconciled`,
          ]
        : []),
      ...(unreadable.length > 0
        ? [
            `${String(unreadable.length)} position(s) have a negative or unreadable quantity (${unreadable.map((p) => `${p.accountId}: ${p.contractId}`).join(", ")}): they are left out, and the view is not reconciled`,
          ]
        : []),
      ...(stale.length > 0
        ? [
            `${String(stale.length)} position(s) are valued on a stale or missing mark (${String(num(staleValue))} dollars): equity is not a current value`,
          ]
        : []),
      ...(outside.length > 0
        ? [
            `${String(outside.length)} position(s) are held by archived accounts (${String(num(outsideValue))} dollars): they count against the limits and are not in equity`,
          ]
        : []),
      ...(pending.length > 0
        ? [
            `${String(pending.length)} position(s) await settlement: their value is not available until the venue pays`,
          ]
        : []),
      ...(inconsistent.length > 0
        ? [
            `${String(inconsistent.length)} position(s) are flagged inconsistent by the ledger: an event is missing`,
          ]
        : []),
      ...(fees && fees.estimated > 0
        ? [`${String(fees.estimated)} fee(s) are estimates until the venue's own figure arrives`]
        : []),
    ],
  };
}
