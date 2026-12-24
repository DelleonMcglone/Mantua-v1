import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickList } from "../assistant/tools-util.ts";
import { accountPnl, type AccountInput } from "../pnl/account-pnl.ts";
import { num } from "../pnl/dec.ts";
import type { LotMethod } from "../pnl/lots.ts";
import { positionPnl } from "../pnl/position-pnl.ts";
import { periodPnl } from "../pnl/tie-out.ts";
import { accountView } from "../pnl/view.ts";
import { balancesAt } from "./balances.ts";
import { reversal } from "./events.ts";
import { buy, ev, fee, HOUR, PAPER, sell, T0 } from "./ledger-fake.ts";
import { ledgerPortfolio } from "./portfolio-state.ts";
import { held, positionsAt } from "./positions.ts";

/**
 * Stage 2 gate finding F3-2 (2026-11-23): one position's cost basis and
 * realized P&L have one definition, Task 023's lots, on every surface.
 */
const END = T0 + 1_000 * HOUR;
// two buys at different costs, then a partial sale: FIFO and average cost disagree
const EVENTS = [
  ev({ type: "deposit", amount: 1_000 }),
  buy("c1", 100, 0.4),
  buy("c1", 100, 0.6),
  fee("c1", "buy", -0.6),
  sell("c1", 150, 0.7),
  fee("c1", "sell", -0.3),
];
const input = (method: LotMethod): AccountInput => ({
  account: PAPER,
  events: EVENTS,
  asOf: END,
  method,
  marks: new Map(),
  pending: new Set(),
  expectedPayout: new Map(),
  decisionMid: new Map(),
});
const position = (method: LotMethod) => held(positionsAt(EVENTS, END, new Set(), method)).at(0);

void describe("one cost-basis definition (Stage 2 gate F3-2)", () => {
  void it("the position view takes realized P&L and cost basis from the lots, by the lot method", () => {
    // FIFO: the sale closes lot 1 (100 at 40) and half of lot 2 (50 at 30, fee 0.30):
    // 105 − 70 − 0.30 − 0.30 = 34.40; 50 left at 30 + 0.30
    const fifo = position("fifo");
    assert.deepEqual(
      [fifo?.realized, fifo?.costBasis, fifo?.averageCost, fifo?.lotMethod],
      [34.4, 30.3, 0.606, "fifo"],
    );
    // average cost: one pool of 200 at 100 + 0.60; 150 closed at 75 + 0.45:
    // 105 − 75 − 0.45 − 0.30 = 29.25; 50 left at 25 + 0.15
    const avg = position("average");
    assert.deepEqual(
      [avg?.realized, avg?.costBasis, avg?.averageCost, avg?.lotMethod],
      [29.25, 25.15, 0.503, "average"],
    );
  });

  for (const method of ["fifo", "average"] as const) {
    void it(`one position's realized P&L and cost basis are the same number on every surface (${method})`, () => {
      const p = position(method);
      assert.ok(p);
      const lots = positionPnl({
        ...input(method),
        mark: null,
        pendingSettlement: false,
        expectedPayout: null,
      });
      const account = accountPnl(input(method));
      const period = accountView(
        periodPnl(null, account),
        "exit",
        { available: false, reason: "test" },
        { start: false, end: false },
        null,
      );
      const ofAccount = account.positions.find((x) => x.contractId === "c1")?.pnl;
      // realized: the position view, the lots, the account's positions, and get_pnl's view
      assert.deepEqual(
        [num(lots.realized.all.total), num(ofAccount?.realized.all.total ?? 0n)],
        [p.realized, p.realized],
      );
      assert.equal(period.realized.all.total, p.realized);
      // cost basis: the lots, balances, PortfolioState, and the assistant's and /ops/flow's pick
      const balances = balancesAt(PAPER, EVENTS, END, { method });
      const state = ledgerPortfolio("paper", [balances], [p], new Map());
      assert.ok(state.ok);
      const [picked] = pickList([p], ["averageCost", "costBasis"]);
      assert.deepEqual(
        [
          num(lots.open.basis),
          balances.lockedInPositions,
          state.state.positions().at(0)?.costUsd,
          picked["costBasis"],
        ],
        [p.costBasis, p.costBasis, p.costBasis, p.costBasis],
      );
      assert.equal(picked["averageCost"], p.averageCost);
    });

    void it(`the tie-out still holds, and equity at 022's cost basis is 023's equity (${method})`, () => {
      const account = accountPnl(input(method));
      assert.equal(periodPnl(null, account).tieOut.ok, true);
      // an unmarked holding is carried at its cost basis: both modules agree on that equity
      const p = position(method);
      const balances = balancesAt(PAPER, EVENTS, END, { method });
      assert.equal(balances.cash + (p?.costBasis ?? 0), num(account.equity));
      const state = ledgerPortfolio("paper", [balances], p ? [p] : [], new Map());
      assert.ok(state.ok);
      assert.equal(state.state.capitalUsd(), num(account.equity));
    });
  }

  void it("a reversed sale leaves no realized P&L and the full cost basis", () => {
    const sale = EVENTS[4];
    assert.ok(sale);
    const undone = [...EVENTS, ev({ ...reversal(sale, "the venue cancelled the sale") })];
    const p = held(positionsAt(undone, END, new Set(), "fifo")).at(0);
    // the sell fee stays, as a fee on the position
    assert.deepEqual([p?.quantity, p?.costBasis], [200, 100.9]);
  });

  void it("ledger/positions.ts holds no cost-basis arithmetic: it reads no money and imports its figures from pnl/", () => {
    const src = readFileSync(new URL("./positions.ts", import.meta.url), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /\.amount\b/, "reads an event's cash amount");
    assert.doesNotMatch(code, /\.price\b/, "reads a fill price");
    assert.doesNotMatch(code, /Math\.round|\br6\b|1e6/, "rounds money in float");
    assert.doesNotMatch(
      code,
      /(costBasis|averageCost|realized)\s*[-+*/]=/,
      "accumulates a cost figure",
    );
    assert.match(code, /from "\.\.\/pnl\/cost-basis\.ts"/);
  });
});
