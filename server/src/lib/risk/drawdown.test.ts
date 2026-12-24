import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { A1, trade } from "../attribution/attribution-fake.ts";
import { micro, num } from "../pnl/dec.ts";
import { drivers } from "./drawdown-attr.ts";
import { drawdowns, type Day } from "./drawdown.ts";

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
  void it("a reset on the day of a loss leaves the loss its full share; an archived position's loss still counts", () => {
    const day = (k: number, start: number, end: number, pnl: number, archivedPnl: number): Day => ({
      t: T + k * DAY,
      startEquity: micro(start),
      endEquity: micro(end),
      pnl: micro(pnl),
      archivedPnl: micro(archivedPnl),
      stale: false,
    });
    // 1000 loses 100 and is replaced by a new 1000; the next day the old account loses 50 more
    const d = drawdowns([day(1, 1000, 1000, -100, -100), day(2, 1000, 1000, -50, -50)]);
    assert.deepEqual(
      d.underwater.map((u) => [u.pct, num(u.usd)]),
      [
        [-0.1, -100],
        [-0.145, -150],
      ],
    );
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
