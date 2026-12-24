import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { accountPnl } from "./account-pnl.ts";
import { NOT_TAX_ADVICE, periodsCsv, realizedLotsCsv } from "./csv.ts";
import { micro } from "./dec.ts";
import { dollarView } from "./dollars.ts";
import { groupBy, type Labels, type Row } from "./group.ts";
import { periodAt, periodsBetween } from "./periods.ts";
import { input } from "./pnl-fake.ts";
import { renderPnl } from "./render.ts";
import { simpleReturn, timeWeightedReturn } from "./returns.ts";
import { periodPnl } from "./tie-out.ts";
import { accountView } from "./view.ts";

const at = (s: string): number => Date.parse(s);

void describe("periods (Task 023)", () => {
  void it("a day, an NFL week from Tuesday, and a season from March", () => {
    const sunday = at("2026-11-22T20:00:00Z");
    assert.deepEqual(periodAt("day", sunday), {
      kind: "day",
      start: at("2026-11-22T00:00:00Z"),
      end: sunday,
      label: "2026-11-22",
    });
    const week = periodAt("nfl_week", sunday);
    assert.deepEqual(
      [week.start, week.end, week.label],
      [at("2026-11-17T08:00:00Z"), sunday, "NFL week from 2026-11-17"],
    );
    // Thursday night and Monday night of one slate are the same week; Tuesday afternoon is the next
    assert.equal(
      periodAt("nfl_week", at("2026-11-20T01:20:00Z")).start,
      periodAt("nfl_week", at("2026-11-24T01:15:00Z")).start,
    );
    assert.equal(
      periodAt("nfl_week", at("2026-11-24T18:00:00Z")).start,
      at("2026-11-24T08:00:00Z"),
    );
    assert.equal(periodAt("season", sunday).label, "2026 season");
    assert.equal(periodAt("season", at("2027-01-17T20:00:00Z")).label, "2026 season");
    assert.equal(periodAt("season", at("2027-03-02T00:00:00Z")).label, "2027 season");
    assert.deepEqual([periodAt("all", sunday).start, periodAt("all", sunday).end], [0, sunday]);
  });
  void it("periods in a row cover a span with no gap, the last ending at as_of", () => {
    const days = periodsBetween("day", at("2026-11-20T15:00:00Z"), at("2026-11-22T20:00:00Z"));
    assert.deepEqual(
      days.map((d) => d.label),
      ["2026-11-20", "2026-11-21", "2026-11-22"],
    );
    for (let k = 1; k < days.length; k += 1) assert.equal(days[k]?.start, days[k - 1]?.end);
    assert.equal(days.at(-1)?.end, at("2026-11-22T20:00:00Z"));
    assert.equal(
      periodsBetween("nfl_week", at("2026-11-01T00:00:00Z"), at("2026-11-22T20:00:00Z")).length,
      4,
    );
  });
});

void describe("return measures (Task 023)", () => {
  void it("simple: P&L ÷ the starting equity plus the money added", () => {
    assert.equal(simpleReturn(micro(20.2), 0n, micro(1000)), 0.0202);
    // money taken out does not shrink the capital it is measured against
    assert.equal(simpleReturn(micro(50), micro(500), micro(-100)), 0.1);
    assert.equal(simpleReturn(micro(5), 0n, 0n), null);
  });
  void it("time-weighted: a deposit does not distort it, where it does distort the simple return", () => {
    // 100 grows to 110; 100 is deposited (210); that grows to 231: 1.1 × 1.1 − 1 = 21%
    const twr = timeWeightedReturn(
      micro(100),
      [{ equityBefore: micro(110), amount: micro(100) }],
      micro(231),
    );
    assert.equal(twr, 0.21);
    // the same money earned 31 on 200 by the simple measure
    assert.equal(simpleReturn(micro(31), micro(100), micro(100)), 0.155);
    // an account that starts empty: the piece before the first deposit is skipped
    assert.equal(
      timeWeightedReturn(0n, [{ equityBefore: 0n, amount: micro(1000) }], micro(1020.2)),
      0.0202,
    );
    assert.equal(timeWeightedReturn(0n, [], 0n), null);
  });
});

void describe("groups and exports (Task 023)", () => {
  const a = accountPnl(input());
  const base: Labels = {
    accountType: "paper",
    venue: "polymarket",
    account: "paper-1",
    game: "g1",
    team: "nfl:BUF",
    contractType: "moneyline",
    callType: "none",
    signalVersion: "none",
    reviewLabel: "none",
  };
  const rows: Row[] = a.positions.map((p) => ({
    contractId: p.contractId,
    pnl: p.pnl,
    labels:
      p.contractId === "c1"
        ? { ...base, callType: "Actionable", signalVersion: "synthesis@v9" }
        : { ...base, game: "g2", team: "nfl:MIA" },
  }));
  void it("every position is counted once in every grouping, and the groups add up to the account", () => {
    const byCall = groupBy(rows, "callType");
    // c1 (linked): realized 7.6, unrealized 11.1; c2 (no call): unrealized 1.5
    assert.deepEqual(
      byCall.map((g) => [g.group, g.positions, g.realized.total, g.unrealized.total, g.total]),
      [
        ["Actionable", 1, 7.6, 11.1, 18.7],
        ["none", 1, 0, 1.5, 1.5],
      ],
    );
    for (const key of ["game", "team", "venue", "accountType", "reviewLabel"] as const) {
      const g = groupBy(rows, key);
      assert.equal(
        g.reduce((s, x) => s + x.positions, 0),
        2,
        key,
      );
      assert.equal(Math.round(g.reduce((s, x) => s + x.total, 0) * 1e6) / 1e6, 20.2, key);
    }
    assert.deepEqual(
      groupBy(rows, "accountType").map((g) => g.group),
      ["paper"],
    );
  });
  void it("the CSV of realized lots and of periods says what it is, and is not tax advice", () => {
    const lots = realizedLotsCsv([a]).split("\n");
    assert.equal(lots[0], NOT_TAX_ADVICE);
    assert.match(lots[0] ?? "", /records, not tax advice/);
    assert.equal(lots[1]?.split(",").length, 16);
    // one lot closed: 40 contracts, cost 20, proceeds 28, fees 0.2 and 0.2, realized 7.6
    assert.match(
      lots[2] ?? "",
      /^paper,paper-1,polymarket,USD,c1,close,fifo,\d+,\d+,[^,]+,40\.000000,20\.000000,28\.000000,0\.200000,0\.200000,7\.600000$/,
    );
    assert.equal(lots.length, 3);
    const p = periodPnl(null, a);
    const csv = periodsCsv([
      {
        accountType: "paper",
        account: "paper-1",
        currency: "USD",
        period: "all time",
        from: 0,
        to: a.asOf,
        lotMethod: "fifo",
        markMethod: "exit",
        realized: p.realized.all.total,
        unrealizedChange: p.unrealizedChange.total,
        total: p.total,
        cumulative: p.total,
        endEquity: p.endEquity,
        startEquity: p.startEquity,
        archivedAtStart: false,
        archived: false,
        tiesOut: p.tieOut.ok,
        final: p.final,
      },
    ]).split("\n");
    assert.equal(csv[0], NOT_TAX_ADVICE);
    assert.match(
      csv[2] ?? "",
      /,fifo,exit,7\.600000,12\.600000,20\.200000,20\.200000,1020\.200000,yes,yes$/,
    );
    assert.match(
      periodsCsv([
        {
          accountType: "live",
          account: "a,b",
          currency: "USDC",
          period: "x",
          from: 0,
          to: 1,
          lotMethod: "fifo",
          markMethod: "exit",
          realized: 0n,
          unrealizedChange: 0n,
          total: 0n,
          cumulative: 0n,
          endEquity: 0n,
          startEquity: 0n,
          archivedAtStart: false,
          archived: false,
          tiesOut: false,
          final: false,
        },
      ]),
      /"a,b".*,NO,NO$/,
    );
  });
  void it("money in this module is exact: only dec.ts converts numbers, and nothing can order or move money", () => {
    const dir = new URL("./", import.meta.url);
    for (const f of readdirSync(dir).filter(
      (x) => x.endsWith(".ts") && !x.endsWith(".test.ts") && !x.endsWith("-fake.ts"),
    )) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "placeOrder",
        "createOrder",
        "cancelOrder",
        "signTypedData",
        "sendTransaction",
        "fetch(",
      ])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
      // floating-point money arithmetic is kept out: no rounding helpers or float parsing outside dec.ts and the ratio-only returns.ts
      if (f !== "dec.ts" && f !== "returns.ts")
        for (const float of ["Math.round(", "parseFloat(", ".toFixed("])
          assert.ok(!src.includes(float), `${f} uses ${float}`);
    }
  });
});

void describe("the P&L report (Task 023)", () => {
  void it("heads each section with its type and methods, keeps realized, unrealized and pending apart, and says NOT FINAL first", () => {
    const end = accountPnl(
      input({ pending: new Set(["c2"]), expectedPayout: new Map([["c2", 1]]) }),
    );
    const p = periodPnl(null, end);
    const feed = {
      accountType: "paper" as const,
      comparisons: [],
      bias: { n: 0, meanExcessPerContract: null, alerts: [] },
      skipped: [],
    };
    const series = {
      accountType: "paper" as const,
      lotMethod: "fifo" as const,
      markMethod: "exit" as const,
      rows: [],
      curve: [],
      returns: [],
    };
    const result = (final: boolean) => ({
      accountType: "paper" as const,
      period: periodAt("all", end.asOf),
      lotMethod: "fifo" as const,
      markMethod: "exit" as const,
      asOf: end.asOf,
      accounts: [
        accountView(p, "exit", dollarView(p, null, null), { start: false, end: false }, null),
      ],
      groups: null,
      final,
      notFinalBecause: final ? [] : ["paper-1: the tie-out fails"],
      states: { ends: [end], periods: [p] },
    });
    const md = renderPnl(end.asOf, [{ result: result(true), series, feed, methods: [] }]);
    assert.match(md, /^## PAPER accounts — all time$/m);
    assert.match(md, /Lot method: fifo\. Mark method: exit\./);
    assert.match(md, /\*\*Final:\*\* every account ties out to its balance\./);
    // c1: realized 7.6 and unrealized 11.1; c2 pending at an expected payout of 50 against a cost of 20
    assert.match(md, /\| \*\*Realized, all\*\* \| 8\.8 \| 0\.4 \| 0\.8 \| 7\.6 \|/);
    assert.match(md, /\| Change in unrealized \(exit marks\) \| 13\.2 \| 0\.9 \| 1\.2 \| 11\.1 \|/);
    assert.match(md, /\| Pending settlement \(expected, in neither\) \| 30 \| 0 \| 0 \| 30 \|/);
    assert.match(md, /In dollars: not shown \(no dollar rate for USD at the period's start\)\./);
    assert.match(md, /records, not tax advice/);
    const bad = renderPnl(end.asOf, [{ result: result(false), series, feed, methods: [] }]);
    assert.match(bad, /\*\*NOT FINAL\.\*\* paper-1: the tie-out fails\./);
    assert.doesNotMatch(bad, /\*\*Final:\*\*/);
  });
});
