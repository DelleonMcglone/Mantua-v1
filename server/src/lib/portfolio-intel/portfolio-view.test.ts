import { test } from "node:test";
import assert from "node:assert/strict";
import type { Balances } from "../ledger/balances.ts";
import { markKey, markPosition, type Mark, type Quote } from "../ledger/mark.ts";
import { ledgerPortfolio } from "../ledger/portfolio-state.ts";
import type { AccountType, LedgerEvent, LedgerPosition } from "../ledger/types.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { buildPortfolioView, type PortfolioView } from "./portfolio-view.ts";

const T = Date.parse("2026-12-20T15:00:00Z");
const HOUR = 3_600_000;

const balance = (over: Partial<Balances> = {}): Balances => {
  const cash = over.cash ?? 1000;
  const lockedInOrders = over.lockedInOrders ?? 0;
  const available = Math.max(cash - lockedInOrders, 0);
  return {
    accountId: "paper-1",
    accountType: "paper",
    venue: "paper",
    currency: "USD",
    archived: false,
    asOf: T,
    cash,
    lockedInOrders,
    lockedInPositions: 0,
    pendingSettlement: 0,
    available,
    usdRate: { currency: "USD", usd: 1, source: "the account is in dollars", at: T },
    cashUsd: cash,
    availableUsd: available,
    estimatedFees: 0,
    ...over,
  };
};
const position = (over: Partial<LedgerPosition> = {}): LedgerPosition => ({
  accountId: "paper-1",
  venue: "paper",
  contractId: "c1",
  side: "long",
  quantity: 100,
  averageCost: 0.5,
  costBasis: 50,
  lotMethod: "fifo",
  openedAt: T - 24 * HOUR,
  bought: [{ at: T - 24 * HOUR, quantity: over.quantity ?? 100, cost: over.costBasis ?? 50 }],
  status: "open",
  realized: 0,
  inconsistent: false,
  links: null,
  ...over,
});
const quote = (proceeds: number, filled: number, at = T): Quote => ({
  at,
  mid: 0.55,
  proceeds,
  filled,
  fee: 0.25,
});
const mark = (p: LedgerPosition, q: Quote | null, lastGood: Quote | null, stale = false): Mark =>
  markPosition({
    position: p,
    asOf: T,
    marketStatus: "open",
    stale,
    staleReasons: stale ? ["book older than the freshness limit"] : [],
    quote: q,
    lastGood,
    payout: null,
  });
const built = (i: Parameters<typeof buildPortfolioView>[0]): PortfolioView => {
  const v = buildPortfolioView(i);
  if (!v.ok) throw new Error(v.reason);
  return v;
};
const sum = (xs: readonly number[]): number => Math.round(xs.reduce((a, x) => a + x, 0) * 1e6);

void test("the parts of equity sum to it exactly, in millionths", () => {
  const ps = [
    position({ contractId: "c1", costBasis: 33.333333, quantity: 70 }),
    position({ contractId: "c2", costBasis: 0.1, quantity: 1 }),
    position({ contractId: "c3", costBasis: 0.2, quantity: 2, status: "pending settlement" }),
  ];
  const marks = new Map([
    ["c1", mark(ps[0], quote(38.611111, 70), null)],
    ["c2", mark(ps[1], quote(0.3, 1), null)],
  ]);
  const v = built({
    accountType: "paper",
    asOf: T,
    balances: [
      balance({
        cash: 966.366667,
        lockedInOrders: 12.1,
        lockedInPositions: 33.433333,
        pendingSettlement: 0.2,
      }),
    ],
    positions: ps,
    marks,
  });
  assert.equal(v.partsSumExactly, true);
  assert.equal(sum(v.parts.map((p) => p.usd)), Math.round(v.equityUsd * 1e6));
  assert.deepEqual(
    v.parts.map((p) => p.name),
    [
      "available",
      "locked in resting orders",
      "open positions (at value)",
      "pending settlement (at value)",
      "unreconciled",
    ],
  );
  // 954.266667 + 12.1 + (38.361111 + 0.05) + 0.2 + 0
  assert.deepEqual(
    v.parts.map((p) => p.usd),
    [954.266667, 12.1, 38.411111, 0.2, 0],
  );
  assert.equal(v.equityUsd, 1004.977778);
  assert.equal(v.lockedCapitalUsd, 45.733333);
  assert.equal(v.reconciled, true);
  assert.equal(v.simulated, true);
  // the two breakdowns of position value each add up to it
  const value = Math.round((v.open.valueUsd + v.pendingSettlement.valueUsd) * 1e6);
  assert.equal(sum(v.byBasis.map((b) => b.valueUsd)), value);
  assert.equal(sum(v.byLiquidity.map((b) => b.valueUsd)), value);
  assert.equal(sum(v.positions.map((p) => p.valueUsd)), value);
});

void test("a stale mark is valued at its last good value and flagged; no mark is valued at cost", () => {
  const ps = [
    position({ contractId: "fresh" }),
    position({ contractId: "stale" }),
    position({ contractId: "none" }),
  ];
  const marks = new Map([
    ["fresh", mark(ps[0], quote(56, 100), null)],
    ["stale", mark(ps[1], quote(70, 100), quote(48, 100, T - 6 * HOUR), true)],
  ]);
  const v = built({
    accountType: "paper",
    asOf: T,
    balances: [balance({ lockedInPositions: 150 })],
    positions: ps,
    marks,
  });
  const by = Object.fromEntries(v.positions.map((p) => [p.contractId, p]));
  assert.equal(by["fresh"].valueUsd, 55.75);
  assert.equal(by["fresh"].staleMark, false);
  // the stale quote of 70 is never used: the last good one is
  assert.equal(by["stale"].valueUsd, 47.75);
  assert.equal(by["stale"].basis, "last good exit value (stale)");
  assert.equal(by["stale"].markAgeMs, 6 * HOUR);
  assert.deepEqual(by["stale"].staleReasons, ["book older than the freshness limit"]);
  assert.equal(by["none"].valueUsd, 50);
  assert.equal(by["none"].basis, "cost (no mark)");
  assert.deepEqual(
    v.staleMarks.map((s) => s.contractId),
    ["none", "stale"],
  );
  assert.equal(v.staleShareOfEquity, 0.0847);
  assert.match(v.warnings.join(" "), /2 position\(s\) are valued on a stale or missing mark/);
  assert.deepEqual(
    v.byLiquidity.map((l) => [l.liquidity, l.positions]),
    [
      ["exitable now", 1],
      ["partly exitable", 0],
      ["not exitable now", 2],
    ],
  );
});

void test("pending settlement, resting orders and thin bids are each shown apart", () => {
  const ps = [
    position({ contractId: "thin", quantity: 100 }),
    position({ contractId: "closed", status: "pending settlement", costBasis: 40 }),
  ];
  const v = built({
    accountType: "paper",
    asOf: T,
    balances: [
      balance({ cash: 500, lockedInOrders: 120, lockedInPositions: 50, pendingSettlement: 40 }),
    ],
    positions: ps,
    // the bids take only 60 of the 100 contracts
    marks: new Map([["thin", mark(ps[0], quote(30, 60), null)]]),
  });
  assert.equal(v.availableUsd, 380);
  assert.equal(v.lockedInOrdersUsd, 120);
  assert.deepEqual(v.pendingSettlement, { positions: 1, costUsd: 40, valueUsd: 40 });
  assert.equal(v.lockedCapitalUsd, 210);
  const by = Object.fromEntries(v.positions.map((p) => [p.contractId, p.liquidity]));
  assert.deepEqual(by, { closed: "not exitable now", thin: "partly exitable" });
  assert.match(v.warnings.join(" "), /await settlement/);
  assert.equal(v.partsSumExactly, true);
});

void test("paper and live are never combined, and a partial dollar total is never shown", () => {
  const live = balance({ accountId: "live-1", accountType: "live" as AccountType });
  const mixed = buildPortfolioView({
    accountType: "paper",
    asOf: T,
    balances: [balance(), live],
    positions: [],
  });
  assert.deepEqual(mixed, {
    ok: false,
    reason: "live-1 is a live account: paper and live are never combined in one view",
  });
  const stray = buildPortfolioView({
    accountType: "paper",
    asOf: T,
    balances: [balance()],
    positions: [position({ accountId: "live-1" })],
  });
  assert.equal(stray.ok, false);
  assert.match(stray.reason, /never added to this view/);
  const unpriced = buildPortfolioView({
    accountType: "live",
    asOf: T,
    balances: [
      balance({
        accountId: "live-1",
        accountType: "live",
        currency: "USDC",
        usdRate: null,
        cashUsd: null,
        availableUsd: null,
      }),
    ],
    positions: [],
  });
  assert.match(unpriced.ok ? "" : unpriced.reason, /no dollar rate for USDC/);
  const liveView = built({ accountType: "live", asOf: T, balances: [live], positions: [] });
  assert.equal(liveView.simulated, false);
});

void test("an account replaced by a reset is no equity, and its position is still listed", () => {
  const ps = [
    position({ accountId: "old", contractId: "c1" }),
    position({ accountId: "new", contractId: "c2", costBasis: 30 }),
  ];
  const balances = [
    balance({ accountId: "old", archived: true, cash: 9950, lockedInPositions: 50 }),
    balance({ accountId: "new", cash: 970, lockedInPositions: 30 }),
  ];
  const state = ledgerPortfolio("paper", balances, ps, new Map());
  assert.ok(state.ok);
  const v = built({
    accountType: "paper",
    asOf: T,
    balances,
    positions: ps,
    state: state.state,
  });
  assert.deepEqual([v.equityUsd, v.availableUsd, v.lockedCapitalUsd], [1000, 970, 30]);
  assert.deepEqual([v.positions.length, v.open.costUsd], [2, 80]);
  assert.deepEqual(v.parts.at(-1), { name: "unreconciled", usd: 0 });
  assert.ok(v.parts.some((p) => /archived accounts/.test(p.name) && p.usd === -50));
  assert.ok(v.partsSumExactly && v.reconciled);
  assert.match(
    v.warnings.join(" "),
    /1 position\(s\) are held by archived accounts \(50 dollars\)/,
  );
});

void test("the view ties out to the state sizing reads, and says when it does not", () => {
  const ps = [position({ contractId: "c1" }), position({ contractId: "c2", costBasis: 30 })];
  const balances = [balance({ cash: 920, lockedInPositions: 80 })];
  const marks = new Map([[markKey(ps[0].accountId, "c1"), mark(ps[0], quote(56, 100), null)]]);
  const state = ledgerPortfolio("paper", balances, ps, new Map(), marks);
  assert.ok(state.ok);
  const v = built({
    accountType: "paper",
    asOf: T,
    balances,
    positions: ps,
    marks,
    state: state.state,
  });
  assert.equal(v.checks.length, 5);
  assert.ok(v.checks.every((c) => c.ok && c.differenceUsd === 0));
  assert.equal(v.reconciled, true);
  const off = built({
    accountType: "paper",
    asOf: T,
    balances,
    positions: ps,
    marks,
    state: paperPortfolio(2000, []),
  });
  assert.equal(off.reconciled, false);
  assert.equal(off.checks.filter((c) => !c.ok).length, 3);
  assert.match(off.warnings.join(" "), /equity against the sizing state's capital: differs by/);
  // the balances' own cost figures are checked too
  const wrongCost = built({
    accountType: "paper",
    asOf: T,
    balances: [balance({ cash: 920, lockedInPositions: 75 })],
    positions: ps,
  });
  assert.equal(wrongCost.reconciled, false);
  assert.equal(wrongCost.checks[0].differenceUsd, 5);
});

void test("cash the balances do not explain is shown as unreconciled, never spread over the parts", () => {
  const v = built({
    accountType: "paper",
    asOf: T,
    // locked in orders exceeds cash, so available is held at zero
    balances: [balance({ cash: 100, lockedInOrders: 130 })],
    positions: [],
  });
  assert.deepEqual(
    v.parts.map((p) => p.usd),
    [0, 130, 0, 0, -30],
  );
  assert.equal(v.equityUsd, 100);
  assert.equal(v.partsSumExactly, true);
  assert.equal(v.reconciled, false);
  assert.match(v.warnings[0], /unreconciled/);
});

void test("fees are a memo from the ledger, with estimates counted, and a broken ledger gets no view", () => {
  const fee = (amount: number, estimated: boolean, accountId = "paper-1"): LedgerEvent => ({
    id: 1,
    recordedAt: T,
    accountId,
    venue: "paper",
    type: "fee",
    contractId: "c1",
    side: "buy",
    quantity: 100,
    price: null,
    amount,
    currency: "USD",
    venueTime: T,
    source: "paper",
    venueRecordId: null,
    reverses: null,
    estimated,
    note: null,
    links: null,
  });
  const v = built({
    accountType: "paper",
    asOf: T,
    balances: [balance()],
    positions: [],
    events: [fee(-1.2, false), fee(-0.35, true), fee(-9, false, "live-1")],
  });
  assert.deepEqual(v.fees, { paidUsd: 1.55, estimatedEvents: 1 });
  assert.equal(v.equityUsd, 1000);
  const broken = buildPortfolioView({
    accountType: "paper",
    asOf: T,
    balances: [balance()],
    positions: [position({ status: "settled" })],
  });
  assert.match(broken.ok ? "" : broken.reason, /the ledger is inconsistent/);
});
