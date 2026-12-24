import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { A1, trade } from "../attribution/attribution-fake.ts";
import { micro, num } from "../pnl/dec.ts";
import { drivers } from "./drawdown-attr.ts";
import type { PeriodRow } from "../pnl/csv.ts";
import { drawdowns, type Day } from "./drawdown.ts";
import { partsOf } from "./series-read.ts";

const DAY = 86_400_000;
const T = Date.parse("2026-11-01T00:00:00Z");
/** Days from (P&L, money added) pairs, starting at 1000 of equity. */
function curve(steps: [number, number][], start = 1000): Day[] {
  let eq = start;
  return steps.map(([pnl, flow], k) => {
    const startEquity = micro(eq);
    eq = eq + pnl + flow;
    return {
      t: T + (k + 1) * DAY,
      startEquity,
      endEquity: micro(eq),
      pnl: micro(pnl),
      stale: false,
    };
  });
}

void describe("historical drawdowns, by hand (Task 026)", () => {
  void it("depth in % and dollars, the peak, low point and recovery, the length and the time to recover", () => {
    // 1000 → 1100 → 990 → 935 → 1050 → 1120
    const d = drawdowns(
      curve([
        [100, 0],
        [-110, 0],
        [-55, 0],
        [115, 0],
        [70, 0],
      ]),
    );
    const e = d.episodes.at(0);
    // index 1.1 at the peak; 0.935 at the low: 0.935 ÷ 1.1 − 1 = −15%. In P&L: 100 → −65 is −165
    assert.deepEqual(
      [
        e?.depthPct,
        num(e?.depthUsd ?? 0n),
        e?.peakAt,
        e?.troughAt,
        e?.recoveredAt,
        e?.lengthDays,
        e?.daysToRecover,
      ],
      [-0.15, -165, T + DAY, T + 3 * DAY, T + 5 * DAY, 4, 2],
    );
    assert.deepEqual(
      [d.current.pct, d.max?.depthPct, d.underwater.map((u) => u.pct)],
      [0, -0.15, [0, -0.1, -0.15, -0.045455, 0]],
    );
  });
  void it("a deposit during a drawdown neither ends nor hides it; a withdrawal does not make one", () => {
    // fall 10%, then 1000 is deposited while still down: equity jumps but the drawdown stays
    const dep = drawdowns(
      curve([
        [-100, 0],
        [0, 1000],
        [-19, 0],
      ]),
    );
    // day 3: −19 on 1900 is −1%; index 0.9 × 0.99 = 0.891
    assert.deepEqual(
      [dep.current.pct, num(dep.current.usd), dep.episodes.length, dep.episodes.at(0)?.recoveredAt],
      [-0.109, -119, 1, null],
    );
    const wd = drawdowns(
      curve([
        [50, 0],
        [0, -500],
        [0, 0],
      ]),
    );
    assert.deepEqual([wd.episodes.length, wd.current.pct], [0, 0]);
  });
  void it("a day in parts multiplies their returns, so money from a reset does not dilute the loss before it", () => {
    const d = drawdowns([
      {
        t: T + DAY,
        startEquity: micro(1000),
        endEquity: micro(4500),
        pnl: micro(-800),
        // 30% lost in the old account, then 10% in the 5000 that replaced it
        parts: [
          { pnl: micro(-300), base: micro(1000) },
          { pnl: micro(-500), base: micro(5000) },
        ],
        stale: false,
      },
    ]);
    assert.deepEqual([d.current.pct, num(d.current.usd)], [-0.37, -800]);
  });
  void it("an ongoing drawdown across a season boundary is one episode; a small account's one loss is a large share; no trades is no drawdown", () => {
    const steps: [number, number][] = [
      [-50, 0],
      ...Array.from({ length: 120 }, () => [0, 0] as [number, number]),
      [-30, 0],
    ];
    const long = drawdowns(curve(steps));
    assert.deepEqual(
      [long.episodes.length, long.episodes.at(0)?.recoveredAt, long.episodes.at(0)?.lengthDays],
      [1, null, 122],
    );
    const small = drawdowns(curve([[-40, 0]], 100));
    assert.equal(small.current.pct, -0.4);
    assert.deepEqual(
      drawdowns(
        curve([
          [0, 0],
          [0, 0],
        ]),
      ).episodes,
      [],
    );
    assert.deepEqual(drawdowns([]).episodes, []);
  });
  void it("what drove a drawdown: the attribution parts of the trades closed in it, and the unrealized rest, adding to the loss", () => {
    const loss = trade(
      { q: 100, proceeds: 0, cost: 50, fees: 1.2, execution: 2 },
      { kind: "settlement", closedAt: T + 2 * DAY, id: "lost" },
    );
    const d = drawdowns(
      curve([
        [100, 0],
        [-53.2, 0],
        [-46.8, 0],
      ]),
    );
    const e = d.episodes.at(0);
    assert.ok(e);
    const r = drivers(e, [loss, { ...A1, closedAt: T - DAY }], "callType", 0.01);
    // the loss of 100: the trade lost 51.2 (expected +4, luck −55.2, fees 0, execution 0) and open positions −48.8
    assert.deepEqual([r.lossUsd, r.trades, r.positions], [-100, ["lost"], ["c1"]]);
    assert.deepEqual(r.parts, [
      { part: "expectedEdge", usd: 4, shareOfLoss: -0.04 },
      { part: "luck", usd: -55.2, shareOfLoss: 0.552 },
      { part: "unrealized (open positions)", usd: -48.8, shareOfLoss: 0.488 },
    ]);
    assert.equal(Math.round(r.parts.reduce((s, p) => s + p.usd, 0) * 1e6) / 1e6, -100);
    assert.deepEqual(r.by.groups, [
      { group: "Actionable", trades: 1, usd: -51.2, shareOfLoss: 0.512 },
    ]);
  });
});

void describe("a day's P&L in parts across paper account resets", () => {
  /** One account's day: its starting equity, the money added and its P&L. */
  const row = (
    account: string,
    [start, added, pnl]: [number, number, number],
    archived: "no" | "today" | "before" = "no",
  ): PeriodRow => ({
    accountType: "paper",
    account,
    currency: "USD",
    period: "a day",
    from: T,
    to: T + DAY,
    lotMethod: "fifo",
    markMethod: "exit",
    realized: micro(pnl),
    unrealizedChange: 0n,
    total: micro(pnl),
    cumulative: micro(pnl),
    startEquity: micro(start),
    endEquity: micro(start + added + pnl),
    archivedAtStart: archived === "before",
    archived: archived !== "no",
    tiesOut: true,
    final: true,
  });
  const reset = new Map([["new", "old"]]);
  const parts = (rows: PeriodRow[], replaced: ReadonlyMap<string, string> = reset) => {
    const out = partsOf(rows, replaced);
    // whatever the split, it is the whole day's P&L
    assert.equal(
      out.reduce((a, p) => a + p.pnl, 0n),
      rows.reduce((a, r) => a + r.total, 0n),
    );
    return out.filter((p) => p.pnl !== 0n).map((p) => [num(p.pnl), num(p.base)]);
  };
  void it("without a reset the day is one part, on the starting equity and any money added", () => {
    assert.deepEqual(parts([row("a", [1000, 0, 50]), row("b", [500, 200, -10])], new Map()), [
      [40, 1700],
    ]);
  });
  void it("a loss is measured on its own account's money, before, on and after the day of the reset", () => {
    assert.deepEqual(
      parts([row("old", [1000, 0, -300], "today"), row("new", [0, 50_000, -5000])]),
      [
        [-300, 1000],
        [-5000, 50_000],
      ],
    );
    assert.deepEqual(parts([row("old", [700, 0, -70], "before"), row("new", [50_000, 0, 0])]), [
      [-70, 700],
    ]);
  });
  void it("a gain in an archived account is measured on all the money in use, on the day of the reset too", () => {
    assert.deepEqual(
      parts([row("old", [1000, 0, 380], "today"), row("new", [0, 50_000, -15_000])]),
      [
        [380, 51_000],
        [-15_000, 50_000],
      ],
    );
    assert.deepEqual(parts([row("old", [1000, 0, 380], "before"), row("new", [35_000, 0, 0])]), [
      [380, 36_000],
    ]);
  });
  void it("accounts of another strategy stand beside each part", () => {
    assert.deepEqual(
      parts([
        row("old", [1000, 0, -100], "before"),
        row("new", [2000, 0, -20]),
        row("side", [3000, 0, 0]),
      ]),
      [
        [-20, 5000],
        [-100, 4000],
      ],
    );
  });
});
