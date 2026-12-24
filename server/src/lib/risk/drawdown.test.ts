import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { A1, trade } from "../attribution/attribution-fake.ts";
import { micro, num } from "../pnl/dec.ts";
import { drivers } from "./drawdown-attr.ts";
import type { Piece } from "../pnl/series-read.ts";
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

void describe("winning back a drawdown, whatever the size of the account", () => {
  /** The drawdown after each [P&L, money it was made on]. */
  const after = (...parts: [number, number][]) =>
    drawdowns(
      parts.map(([pnl, base], k) => ({
        t: T + (k + 1) * DAY,
        startEquity: micro(base),
        endEquity: micro(base + pnl),
        pnl: micro(pnl),
        parts: [{ pnl: micro(pnl), base: micro(base) }],
        stale: false,
      })),
    );
  const pct = (...parts: [number, number][]) => after(...parts).current.pct;
  void it("on less money than it was lost on, only the dollars won come back", () => {
    assert.equal(pct([-15_000, 50_000], [380, 1000]), -0.2924);
    // and what is won after that on the large account counts on the large account
    assert.equal(pct([-15_000, 50_000], [380, 1000], [500, 50_000]), -0.285324);
    assert.equal(pct([-15_000, 50_000], [14_999, 1000]), -0.00002);
    const all = after([-15_000, 50_000], [15_000, 1000]);
    assert.deepEqual([all.current.pct, all.episodes.at(0)?.recoveredAt], [0, T + 2 * DAY]);
  });
  void it("on more money, by the percentage of that money", () => {
    assert.equal(pct([-3000, 10_000], [3000, 20_000]), -0.195);
  });
  void it("the latest loss is won back first, each at its own rate", () => {
    // 100 of a 1,000 account is a tenth; the 380 after it is of the 15,000
    assert.equal(pct([-15_000, 50_000], [-100, 1000]), -0.37);
    assert.equal(pct([-15_000, 50_000], [-100, 1000], [100, 900]), -0.3);
    assert.equal(pct([-15_000, 50_000], [-100, 1000], [480, 900]), -0.2924);
  });
  void it("losses of several accounts are each won back at their own rate, in any order", () => {
    // each round every account loses and wins back the same dollars, in an order drawn at random
    let seed = 5;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    const reset = new Map([["new", "old"]]);
    for (let run = 0; run < 100; run++) {
      const money = new Map([
        ["old", 10_000],
        ["new", Math.round(10 ** (3 + random() * 2))],
        ["side", Math.round(10 ** (3 + random() * 2))],
      ]);
      const days: Day[] = [];
      const result = (id: string, pnl: number) => {
        const piece = [...money].map(([account, m]) => ({
          account,
          money: micro(m),
          pnl: micro(account === id ? pnl : 0),
          archived: account === "old",
        }));
        money.set(id, (money.get(id) ?? 0) + pnl);
        days.push({
          t: T + days.length * DAY,
          startEquity: 0n,
          endEquity: 0n,
          pnl: micro(pnl),
          parts: partsOf(piece, reset),
          stale: false,
        });
      };
      for (let round = 0; round < 6; round++) {
        const falls = [...money].map(([id, m]) => ({ id, by: Math.round(m * random() * 0.6) }));
        const order = () => falls.map((f) => ({ ...f, k: random() })).sort((a, b) => a.k - b.k);
        for (const f of order()) result(f.id, -f.by);
        for (const f of order()) result(f.id, f.by);
      }
      const left = drawdowns(days).current.pct;
      assert.ok(Math.abs(left) < 2e-6, `run ${String(run)}: ${String(left)}`);
    }
  });
  void it("a small loss on much money is not swapped for a large one on little", () => {
    const rounds = Array.from({ length: 30 }, (): [number, number][] => [
      [-500, 1_000_000],
      [500, 1000],
    ]).flat();
    assert.equal(pct([-15_000, 50_000], ...rounds), -0.3);
  });
  void it("bets that cancel out between a large archived account and a small one win nothing back", () => {
    const big = { accounts: ["big"], archived: true };
    const small = { accounts: ["small"], archived: false };
    const day = (k: number, ...parts: NonNullable<Day["parts"]>): Day => ({
      t: T + k * DAY,
      startEquity: 0n,
      endEquity: 0n,
      pnl: parts.reduce((a, p) => a + p.pnl, 0n),
      parts,
      stale: false,
    });
    const d = drawdowns([
      day(1, { pnl: micro(-15_000), base: micro(50_000), by: small }),
      day(
        2,
        { pnl: micro(-15_000), base: micro(1_000_000), by: big },
        { pnl: micro(15_000), base: micro(35_000), by: small },
      ),
    ]);
    assert.deepEqual(
      d.underwater.map((u) => u.pct),
      [-0.3, -0.3],
    );
  });
  void it("with no more P&L than before, the drawdown is never smaller than it was then", () => {
    let seed = 3;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (let run = 0; run < 300; run++) {
      const days = Array.from({ length: 30 }, (_, k): Day => {
        const base = Math.round(10 ** (2 + random() * 4));
        const pnl = Math.round((random() - 0.5) * Math.min(base, 2000));
        const by = {
          accounts: [["a", "b", "c"][Math.floor(random() * 3)]],
          archived: random() < 0.5,
        };
        const parts = [{ pnl: micro(pnl), base: micro(base), by }];
        return {
          t: T + k * DAY,
          startEquity: 0n,
          endEquity: 0n,
          pnl: micro(pnl),
          parts,
          stale: false,
        };
      });
      const at = drawdowns(days).underwater;
      let cum = 0;
      const seen = at.map((u, k) => ({ pct: u.pct, cum: (cum += num(days[k].pnl)) }));
      for (const [k, now] of seen.entries()) {
        // the last time P&L stood at or above this level, on the way down to it
        const before = seen.slice(0, k).findLast((x) => x.cum >= now.cum);
        if (
          before &&
          seen.slice(seen.indexOf(before), k).every((x) => x === before || x.cum <= now.cum)
        )
          assert.ok(now.pct <= before.pct + 2e-6, `run ${String(run)}, day ${String(k)}`);
      }
    }
  });
  void it("in one account, a loss won back at once changes nothing after it, whatever money moved before", () => {
    const start: [number, number][] = [
      [-7030, 49_200],
      [-2380, 5800],
      [3300, 6900],
    ];
    const straight = pct(...start, [2850, 10_200]);
    const swung = pct(...start, [-1120, 10_200], [1120, 9080], [2850, 10_200]);
    assert.ok(Math.abs(swung - straight) < 2e-6, `${String(swung)}, not ${String(straight)}`);
  });
  void it("swings that cancel out while already down leave it where it was", () => {
    let seed = 13;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (let run = 0; run < 300; run++) {
      const from = [
        { accounts: ["old"], archived: true },
        { accounts: ["new", "side"], archived: false },
      ].map((by) => ({ by, base: Math.round(10 ** (3 + random() * 2)) }));
      const parts: NonNullable<Day["parts"]>[number][] = [
        { pnl: micro(-3000), base: micro(10_000), by: from[1].by },
        // won on more money: these dollars win back less than their share
        { pnl: micro(1000), base: micro(40_000), by: from[1].by },
      ];
      const start = 0.7 * 1.025 - 1;
      // each goes down and up at random, never above where it started, and ends there
      const down = [0, 0];
      const go = (k: number, to: number) => {
        const pnl = micro(down[k] - to);
        if (pnl !== 0n) parts.push({ pnl, base: micro(from[k].base - down[k]), by: from[k].by });
        down[k] = to;
      };
      for (let step = 0; step < 20; step++) {
        const k = random() < 0.5 ? 0 : 1;
        go(k, Math.round(from[k].base * random() * 0.5));
      }
      go(0, 0);
      go(1, 0);
      const got = drawdowns([
        { t: T, startEquity: 0n, endEquity: 0n, pnl: micro(-2000), parts, stale: false },
      ]).current.pct;
      assert.ok(Math.abs(got - start) < 2e-6, `run ${String(run)}: ${String(got)}`);
    }
  });
  void it("a new loss always makes it deeper, by its share of the money it was made on", () => {
    const old = { accounts: ["old"], archived: true };
    const now = { accounts: ["new"], archived: false };
    const results = [
      { pnl: -3000, base: 10_000, by: old },
      { pnl: -1000, base: 100_000, by: now },
      // P&L is back at -1,000, where the drawdown was 10%
      { pnl: 3000, base: 7000, by: old },
      { pnl: -1000, base: 100_000, by: now },
    ];
    const d = drawdowns(
      results.map((x, k) => ({
        t: T + k * DAY,
        startEquity: 0n,
        endEquity: 0n,
        pnl: micro(x.pnl),
        parts: [{ pnl: micro(x.pnl), base: micro(x.base), by: x.by }],
        stale: false,
      })),
    );
    assert.deepEqual(
      d.underwater.map((u) => u.pct),
      [-0.3, -0.307, -0.1, -0.109],
    );
  });
  void it("a gain past the peak is a new peak, and a loss after it starts there", () => {
    const d = after([-100, 1000], [200, 900], [-110, 1100]);
    assert.deepEqual([d.current.pct, d.episodes.length], [-0.1, 2]);
    assert.equal(d.episodes.at(1)?.peakAt, T + 2 * DAY);
  });
  void it("a peak reached and lost again within one day ends one drawdown and starts another", () => {
    const day = (k: number, parts: [number, number][]): Day => ({
      t: T + k * DAY,
      startEquity: 0n,
      endEquity: 0n,
      pnl: micro(parts.reduce((a, p) => a + p[0], 0)),
      parts: parts.map(([pnl, base]) => ({ pnl: micro(pnl), base: micro(base) })),
      stale: false,
    });
    const d = drawdowns([
      day(1, [[-100, 1000]]),
      day(2, [
        [200, 900],
        [-110, 1100],
      ]),
    ]);
    assert.deepEqual(
      d.episodes.map((e) => [e.depthPct, num(e.depthUsd), e.recoveredAt]),
      [
        [-0.1, -100, T + 2 * DAY],
        [-0.1, -110, null],
      ],
    );
  });
  void it("a peak inside a day is dated to its moment, so what was lost after it falls in the drawdown", () => {
    const noon = T + DAY / 2;
    const d = drawdowns([
      {
        t: T + DAY,
        startEquity: micro(1000),
        endEquity: micro(990),
        pnl: micro(-10),
        parts: [
          { pnl: micro(100), base: micro(1000), t: noon },
          { pnl: micro(-110), base: micro(1100), t: T + DAY },
        ],
        stale: false,
      },
    ]);
    assert.deepEqual([d.episodes[0].peakAt, d.episodes[0].troughAt], [noon, T + DAY]);
  });
  void it("everything lost stays lost", () => {
    assert.equal(pct([-1000, 1000], [500, 1000]), -1);
  });
  void it("with no money moved it is the time-weighted index, for any run of results", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (let run = 0; run < 200; run++) {
      let money = 10_000;
      let index = 1;
      let peak = 1;
      const parts: [number, number][] = [];
      for (let k = 0; k < 40; k++) {
        const pnl = Math.round((random() - 0.5) * 0.4 * money * 100) / 100;
        parts.push([pnl, money]);
        index *= 1 + pnl / money;
        peak = Math.max(peak, index);
        money = Math.round((money + pnl) * 100) / 100;
      }
      const got = pct(...parts);
      assert.ok(Math.abs(got - (index / peak - 1)) < 2e-6, `run ${String(run)}: ${String(got)}`);
    }
  });
  void it("no change of size makes a gain worth more than its dollars", () => {
    let seed = 11;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (let run = 0; run < 200; run++) {
      const parts: [number, number][] = [[-3000, 10_000]];
      let won = 0;
      for (let k = 0; k < 20; k++) {
        const win = Math.round(random() * 10_000) / 100;
        won += win;
        parts.push([win, Math.round(10 ** (1 + random() * 5))]);
      }
      assert.ok(pct(...parts) <= -0.3 * (1 - won / 3000) + 2e-6, `run ${String(run)}`);
    }
  });
});

void describe("the P&L between two moves of money, in parts across paper account resets", () => {
  const row = (account: string, money: number, pnl: number, archived = false): Piece => ({
    account,
    money: micro(money),
    pnl: micro(pnl),
    archived,
  });
  const reset = new Map([["new", "old"]]);
  const parts = (rows: Piece[], replaced: ReadonlyMap<string, string> = reset) => {
    const out = partsOf(rows, replaced);
    // whatever the split, it is the whole P&L
    assert.equal(
      out.reduce((a, p) => a + p.pnl, 0n),
      rows.reduce((a, r) => a + r.pnl, 0n),
    );
    return out.map((p) => [num(p.pnl), num(p.base)]);
  };
  void it("without a reset it is one part, on the money of every account", () => {
    assert.deepEqual(parts([row("a", 1000, 50), row("b", 700, -10)], new Map()), [[40, 1700]]);
    assert.deepEqual(parts([row("a", 1000, 0)], new Map()), []);
  });
  void it("a loss left in an archived account is on its own money", () => {
    assert.deepEqual(parts([row("old", 700, -70, true), row("new", 50_000, 0)]), [[-70, 700]]);
  });
  void it("so is a gain there, which comes after a loss beside it", () => {
    assert.deepEqual(parts([row("old", 1000, 380, true), row("new", 35_000, -3500)]), [
      [-3500, 35_000],
      [380, 1000],
    ]);
  });
  void it("accounts of another strategy stand beside each part", () => {
    assert.deepEqual(
      parts([row("old", 1000, -100, true), row("new", 2000, -20), row("side", 3000, 0)]),
      [
        [-20, 5000],
        [-100, 4000],
      ],
    );
  });
});
