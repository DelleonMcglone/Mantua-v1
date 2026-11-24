import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { balancesAt, totalsByType, usdRate } from "./balances.ts";
import { asOf, invalid, replaceEstimate, reversal } from "./events.ts";
import { buy, ev, fee, HOUR, LIVE, PAPER, sell, T0 } from "./ledger-fake.ts";
import { held, positionsAt } from "./positions.ts";
import { portfolioSettingsAt, readPortfolioSettings } from "./settings.ts";
import type { NewEvent } from "./types.ts";

const END = T0 + 1_000 * HOUR;
const one = (events: ReturnType<typeof ev>[], t = END, closed = new Set<string>()) =>
  positionsAt(events, t, closed).at(0);

void describe("ledger events (Task 022)", () => {
  void it("every event type has a valid form, and its sign rule is enforced", () => {
    const ok: NewEvent[] = [
      ev({ type: "deposit", amount: 500 }),
      ev({ type: "withdrawal", amount: -100 }),
      buy("c1", 100, 0.5),
      sell("c1", 40, 0.6),
      fee("c1", "buy", -0.5),
      ev({ type: "settlement", contractId: "c1", quantity: 60, amount: 60 }),
      ev({ type: "refund", contractId: "c1", quantity: 10, amount: 5 }),
      ev({ type: "transfer", amount: -200, note: "to another venue" }),
      ev({ type: "adjustment", amount: 1.25, source: "manual", note: "venue credit" }),
    ];
    for (const e of ok) assert.deepEqual(invalid(e), [], e.type);
    const bad: [NewEvent, RegExp][] = [
      [ev({ type: "deposit", amount: -5 }), /a deposit is cash in/],
      [ev({ type: "withdrawal", amount: 5 }), /a withdrawal is cash out/],
      [buy("c1", 100, 0.5, { amount: 50 }), /out for a buy/],
      [buy("c1", 0, 0.5), /a quantity and a price/],
      [ev({ type: "fill", amount: -5, quantity: 10, price: 0.5 }), /names its contract and side/],
      [fee("c1", "buy", 0.5), /a fee is cash out/],
      [ev({ type: "settlement", contractId: "c1", quantity: 0, amount: 0 }), /how many contracts/],
      [ev({ type: "refund", amount: 5 }), /a refund names its contract/],
      [ev({ type: "adjustment", amount: 1, source: "manual" }), /an adjustment needs a note/],
      [ev({ type: "adjustment", amount: 1, source: "venue", note: "x" }), /the owner's action/],
      [ev({ type: "deposit", amount: 5, estimated: true }), /only a fee can be estimated/],
    ];
    for (const [e, why] of bad) assert.match(invalid(e).join("; "), why);
  });
  void it("a correction is a reversing event that references the original; nothing else is accepted", () => {
    const original = buy("c1", 100, 0.5);
    const r = reversal(original, "entered twice");
    assert.deepEqual(
      [r.reverses, r.amount, r.quantity, r.type, r.venueRecordId],
      [original.id, 50, 100, "fill", null],
    );
    assert.deepEqual(invalid(r, original), []);
    assert.match(invalid({ ...r, note: null }, original).join(), /a reversal needs a note/);
    assert.match(invalid({ ...r, amount: 49 }, original).join(), /the opposite amount/);
    assert.match(invalid({ ...r, quantity: 90 }, original).join(), /repeats the original/);
    assert.match(invalid(r, null).join(), /not in the ledger/);
    const again = reversal(
      { ...ev({ type: "fill", amount: 50 }), ...r, id: 99, recordedAt: 0 },
      "undo the undo",
    );
    assert.match(
      invalid(again, { ...original, ...r, id: 99, recordedAt: 0 }).join(),
      /cannot itself be reversed/,
    );
  });
  void it("an estimated fee is replaced, not edited: the estimate is reversed and the actual fee appended", () => {
    const estimate = fee("c1", "buy", -0.5, { estimated: true, venueRecordId: null });
    const actual = fee("c1", "buy", -0.62, { venueRecordId: "fee-1" });
    const [undo, real] = replaceEstimate(estimate, actual);
    assert.deepEqual(
      [undo.reverses, undo.amount, real.amount, real.estimated],
      [estimate.id, 0.5, -0.62, false],
    );
  });
});

void describe("positions from the ledger, by hand (Task 022)", () => {
  // buy 100 @ 0.50 (fee 0.50), buy 50 @ 0.60, sell 60 @ 0.70 (fee 0.20), then settled at 1
  const b1 = buy("c1", 100, 0.5);
  const f1 = fee("c1", "buy", -0.5);
  const b2 = buy("c1", 50, 0.6);
  const s1 = sell("c1", 60, 0.7);
  const f2 = fee("c1", "sell", -0.2);
  const paid = ev({ type: "settlement", contractId: "c1", quantity: 90, amount: 90 });
  void it("average cost includes fees; partial fills add up; a sell closes by Task 023's lots", () => {
    // after the two buys: 150 contracts, cost 50 + 0.5 + 30 = 80.5, average 0.536667
    const open = one([b1, f1, b2]);
    assert.deepEqual(
      [open?.quantity, open?.costBasis, open?.averageCost, open?.status],
      [150, 80.5, 0.536667, "open"],
    );
    assert.equal(open?.openedAt, b1.venueTime);
    // FIFO (the default lot method): the sell takes 60 of the first lot at 30 + 0.30 of its fee;
    // realized 42 − 30 − 0.3 − 0.2 = 11.5; 40 of lot 1 (20.2) and lot 2 (30) left = 50.2
    const sold = [b1, f1, b2, s1, f2];
    const after = one(sold);
    assert.deepEqual([after?.quantity, after?.costBasis, after?.realized], [90, 50.2, 11.5]);
    // average cost: cost down 60 × 0.536667 = 32.2 → 48.3; realized 42 − 32.2 − 0.2 = 9.6
    const avg = positionsAt(sold, END, new Set(), "average").at(0);
    assert.deepEqual([avg?.costBasis, avg?.realized, avg?.lotMethod], [48.3, 9.6, "average"]);
  });
  void it("as of a past time only the events up to then count", () => {
    const all = [b1, f1, b2, s1, f2, paid];
    assert.equal(one(all, b2.venueTime)?.quantity, 150);
    assert.equal(one(all, b1.venueTime)?.costBasis, 50);
    assert.deepEqual(positionsAt(all, T0), []);
    assert.deepEqual(
      asOf(all, f1.venueTime).map((e) => e.id),
      [b1.id, f1.id],
    );
  });
  void it("settlement closes and pays; a closed market not yet paid is pending settlement", () => {
    const all = [b1, f1, b2, s1, f2, paid];
    // realized 11.5 + (90 − 50.2) = 51.3: once all is closed, every lot method agrees
    const p = one(all);
    assert.deepEqual(
      [p?.quantity, p?.costBasis, p?.realized, p?.status, p?.averageCost],
      [0, 0, 51.3, "settled", null],
    );
    assert.equal(one([b1, f1, b2, s1, f2], END, new Set(["c1"]))?.status, "pending settlement");
    assert.equal(held(positionsAt(all, END)).length, 0);
  });
  void it("a void refunds the price and closes the position; a later fee refund is added to the result", () => {
    const b = buy("c2", 10, 0.4);
    const f = fee("c2", "buy", -0.1);
    const voided = ev({ type: "refund", contractId: "c2", quantity: 10, amount: 4 });
    // refunded 4 against a cost of 4.1 → −0.1; the fee refund of 0.1 brings it to 0
    assert.deepEqual(
      [one([b, f, voided])?.status, one([b, f, voided])?.realized],
      ["voided", -0.1],
    );
    const feeBack = ev({ type: "refund", contractId: "c2", amount: 0.1 });
    assert.equal(one([b, f, voided, feeBack])?.realized, 0);
    // a fee refund while the position is open lowers its cost instead
    assert.equal(one([b, f, feeBack])?.costBasis, 4);
  });
  void it("a reversal undoes its event; selling more than is held is flagged; a sold-out position is closed", () => {
    const dup = buy("c3", 100, 0.5);
    const again = buy("c3", 100, 0.5);
    const undo = { ...ev({ type: "fill", amount: 0 }), ...reversal(again, "duplicate") };
    assert.deepEqual(
      [
        one([dup, again])?.quantity,
        one([dup, again, undo])?.quantity,
        one([dup, again, undo])?.costBasis,
      ],
      [200, 100, 50],
    );
    assert.equal(one([buy("c4", 10, 0.5), sell("c4", 15, 0.5)])?.inconsistent, true);
    assert.equal(one([buy("c5", 10, 0.5), sell("c5", 10, 0.6)])?.status, "closed");
  });
});

void describe("balances from the ledger (Task 022)", () => {
  const dep = ev({ type: "deposit", amount: 1000 });
  const b = buy("c1", 100, 0.5);
  const f = fee("c1", "buy", -0.5, { estimated: true });
  void it("cash, locked, pending settlement and available, by hand and at a past time", () => {
    // 1000 − 50 − 0.5 = 949.5 cash; 50.5 locked in the open position
    const now = balancesAt(PAPER, [dep, b, f], END);
    assert.deepEqual(
      [
        now.cash,
        now.lockedInPositions,
        now.pendingSettlement,
        now.lockedInOrders,
        now.available,
        now.estimatedFees,
      ],
      [949.5, 50.5, 0, 0, 949.5, 1],
    );
    assert.equal(balancesAt(PAPER, [dep, b, f], dep.venueTime).cash, 1000);
    const closed = balancesAt(PAPER, [dep, b, f], END, {
      closed: new Set(["c1"]),
      lockedInOrders: 100,
    });
    assert.deepEqual(
      [closed.lockedInPositions, closed.pendingSettlement, closed.available],
      [0, 50.5, 849.5],
    );
    // another account's events are not counted
    assert.equal(balancesAt(LIVE, [dep, b, f], END).cash, 0);
  });
  void it("a stablecoin is its own balance: a dollar value needs the owner's setting or a recorded rate", () => {
    const usdc = ev({
      type: "deposit",
      amount: 200,
      accountId: LIVE.id,
      currency: "USDC",
      source: "venue",
    });
    assert.deepEqual(
      [
        balancesAt(LIVE, [usdc], END).cash,
        balancesAt(LIVE, [usdc], END).cashUsd,
        balancesAt(LIVE, [usdc], END).usdRate,
      ],
      [200, null, null],
    );
    assert.equal(balancesAt(LIVE, [usdc], END, { treatAsUsd: ["USDC"] }).cashUsd, 200);
    const rates = [
      { currency: "USDC", usd: 0.999, source: "recorded", at: T0 },
      { currency: "USDC", usd: 0.9995, source: "recorded", at: END + 1 },
    ];
    const at = balancesAt(LIVE, [usdc], END, { rates });
    assert.deepEqual(
      [at.cashUsd, at.usdRate?.usd, at.usdRate?.source, at.usdRate?.at],
      [199.8, 0.999, "recorded", T0],
    );
    assert.equal(usdRate("USD", END)?.usd, 1);
    assert.equal(usdRate("USDC", T0 - 1, { rates }), null);
  });
  void it("paper and live are never added together, and a partial dollar total is not shown", () => {
    const live = ev({
      type: "deposit",
      amount: 200,
      accountId: LIVE.id,
      currency: "USDC",
      source: "venue",
    });
    const all = [
      balancesAt(PAPER, [dep, b, f, live], END),
      balancesAt(LIVE, [dep, b, f, live], END),
    ];
    const paper = totalsByType(all, "paper");
    assert.deepEqual(
      [
        paper.accountType,
        paper.accounts,
        paper.byCurrency.map((c) => [c.currency, c.cash]),
        paper.cashUsd,
      ],
      ["paper", 1, [["USD", 949.5]], 949.5],
    );
    const liveTotals = totalsByType(all, "live");
    assert.deepEqual(
      [liveTotals.accounts, liveTotals.byCurrency.at(0)?.cash, liveTotals.cashUsd],
      [1, 200, null],
    );
  });
  void it("settings are versioned data: nothing is treated as a dollar by default", () => {
    const all = readPortfolioSettings();
    const first = portfolioSettingsAt(all, Date.parse("2026-11-22T12:00:00Z"));
    assert.deepEqual(
      [first?.version, first?.treatAsUsd, first?.tolerances, first?.lotMethod],
      [1, [], { cash: 0.01, quantity: 0.0001 }, undefined],
    );
    // a later version takes over from its own date; the lot method (Task 023) defaults to FIFO
    const v = portfolioSettingsAt(all, END);
    assert.deepEqual(
      [v?.treatAsUsd, v?.tolerances, v?.lotMethod],
      [[], { cash: 0.01, quantity: 0.0001 }, "fifo"],
    );
    assert.ok((v?.version ?? 0) >= 2);
  });
});
