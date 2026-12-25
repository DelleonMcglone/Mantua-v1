import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allocationBy, capitalView, limitUsage } from "./allocation.ts";
import { concentration, sharesBy } from "./concentration.ts";
import { AS_OF, CAPITAL, LIMITS, P1, P2, PORTFOLIO, position } from "./exposure-fake.ts";
import { byGameOutcome, byTeam, pnlIn } from "./outcomes.ts";
import { exposureSettingsAt, readExposureSettings } from "./settings.ts";

void describe("capital allocation and limits (Task 024)", () => {
  void it("capital: equity, cash, positions at cost and at exit value, pending, available, and stale marks named", () => {
    const pending = position({
      contractId: "old",
      gameId: "g0",
      cost: 30,
      exitValue: null,
      pending: true,
    });
    const c = capitalView(CAPITAL, [...PORTFOLIO, pending]);
    // at cost 204 + 45 + 150 + 90 = 489; at exit 220 + 44 + 150 + (no value: 90 at cost) = 504
    assert.deepEqual(
      [
        c.equity,
        c.cash,
        c.available,
        c.inPositionsAtCost,
        c.inPositionsAtExit,
        c.pendingSettlement,
        c.stale,
      ],
      [10_000, 9_511, 9_511, 489, 504, 30, ["phi-13"]],
    );
  });
  void it("allocation by any key, with each group's share of the capital in positions", () => {
    assert.deepEqual(
      allocationBy(PORTFOLIO, "game").map((g) => [g.group, g.positions, g.cost, g.share]),
      [
        ["g1", 2, 249, 0.5092],
        ["g2", 1, 150, 0.3067],
        ["g3", 1, 90, 0.184],
      ],
    );
    assert.deepEqual(
      allocationBy(PORTFOLIO, "team").map((g) => [g.group, g.cost]),
      [
        ["nfl:PHI", 240],
        ["nfl:BUF", 204],
        ["nfl:MIA", 45],
      ],
    );
    assert.deepEqual(
      allocationBy(PORTFOLIO, "week").map((g) => [g.group, g.cost]),
      [
        ["2026 week 12", 399],
        ["2026 week 13", 90],
      ],
    );
    assert.deepEqual(
      allocationBy(PORTFOLIO, "callType").map((g) => [g.group, g.cost]),
      [
        ["Actionable", 444],
        ["none", 45],
      ],
    );
    for (const key of [
      "venue",
      "account",
      "contractType",
      "signal",
      "thesis",
      "settlementSource",
    ] as const)
      assert.equal(
        allocationBy(PORTFOLIO, key).reduce((a, g) => a + g.cost, 0),
        489,
        key,
      );
  });
  void it("one contract held in two accounts is one position against its limit; on two venues it is two", () => {
    const held = PORTFOLIO.filter((p) => p.contractId === "buf").map((p) => ({ ...p, cost: 150 }));
    const [one] = held;
    assert.ok(one);
    const rows = (other: Partial<typeof one>) =>
      limitUsage(10_000, [one, { ...one, ...other }], LIMITS, AS_OF, 0.8)
        .filter((l) => l.limit === "maximum per position")
        .map((l) => [l.scope, l.usedUsd, l.status, l.contracts]);
    assert.deepEqual(rows({ accountId: "paper-2" }), [["buf", 300, "breached", ["buf"]]]);
    assert.deepEqual(rows({ venue: "another" }), [
      ["buf", 150, "ok", ["buf"]],
      ["buf", 150, "ok", ["buf"]],
    ]);
  });
  void it("each Task 018 limit: used, remaining, share and status, by hand", () => {
    const use = limitUsage(10_000, PORTFOLIO, LIMITS, AS_OF, 0.8);
    const of = (limit: string, scope: string) =>
      use.find((u) => u.limit === limit && u.scope === scope);
    // per position 2% = 200: the 204 position is over. Per game 3% = 300: g1 uses 249 = 83%, past the warning level
    assert.deepEqual(
      [
        of("maximum per position", "buf")?.status,
        of("maximum per position", "buf")?.usedShare,
        of("maximum per position", "buf")?.remainingUsd,
      ],
      ["breached", 1.02, 0],
    );
    const g1 = of("maximum per game", "g1");
    assert.deepEqual(
      [g1?.limitUsd, g1?.usedUsd, g1?.remainingUsd, g1?.usedShare, g1?.status, g1?.contracts],
      [300, 249, 51, 0.83, "warning", ["buf", "mia"]],
    );
    // per team 5% = 500: PHI across two games and weeks uses 240
    assert.deepEqual(
      [of("maximum per team", "nfl:PHI")?.usedUsd, of("maximum per team", "nfl:PHI")?.status],
      [240, "ok"],
    );
    // the week limit counts positions opened in the last 7 days (399); the NFL limit counts all (489 of 2500)
    assert.deepEqual(
      [
        of("maximum per week", "opened in the last 7 days")?.usedUsd,
        of("maximum NFL exposure", "all open positions")?.usedShare,
      ],
      [399, 0.1956],
    );
    // a limit lowered while positions are open shows the breach; nothing is changed
    const tight = limitUsage(10_000, PORTFOLIO, { ...LIMITS, maxPctNflExposure: 0.04 }, AS_OF, 0.8);
    assert.equal(tight.find((u) => u.limit === "maximum NFL exposure")?.status, "breached");
  });
  void it("settings are versioned data: no weekly budget and no signal or venue threshold by default", () => {
    const s = exposureSettingsAt(readExposureSettings(), AS_OF);
    assert.deepEqual(
      [s.version, s.warnLevel, s.weeklyRiskBudgetPct, s.badWeekPercentile, s.concentration],
      [1, 0.8, null, 0.05, { factor: 0.5, signal: null, team: 0.4, venue: null }],
    );
  });
});

void describe("exposure by outcome and team (Task 024)", () => {
  void it("a game's positions combine into one P&L per outcome; both sides offset; the largest loss is the worst outcome", () => {
    assert.deepEqual(
      [pnlIn(P1, "home"), pnlIn(P1, "away"), pnlIn(P1, "tie"), pnlIn(P1, "void")],
      [196, -204, -4, -4],
    );
    const g1 = byGameOutcome(PORTFOLIO).find((g) => g.gameId === "g1");
    // home: 196 − 45 = 151; away: −204 + 55 = −149; tie: −4 + 5 = 1; void: −4 − 1 = −5
    assert.deepEqual(
      [g1?.pnl, g1?.maxLoss, g1?.bothSides, g1?.cost],
      [{ home: 151, away: -149, tie: 1, void: -5 }, -149, true, 249],
    );
    assert.deepEqual(
      byGameOutcome(PORTFOLIO).map((g) => [g.gameId, g.maxLoss]),
      [
        ["g2", -150],
        ["g1", -149],
        ["g3", -90],
      ],
    );
    assert.ok(Math.abs(P2.cost) > 0);
  });
  void it("a team's exposure across games and weeks", () => {
    const phi = byTeam(PORTFOLIO).at(0);
    // PHI in two games and two weeks: 240 at risk, and 500 − 240 = 260 if it wins both
    assert.deepEqual(phi, {
      teamKey: "nfl:PHI",
      positions: 2,
      games: 2,
      weeks: ["2026 week 12", "2026 week 13"],
      atRisk: 240,
      ifTeamWins: 260,
    });
  });
});

void describe("concentration (Task 024)", () => {
  void it("shares by factor, signal, venue and settlement source; an unattributed position is named so", () => {
    // BUF 204 is 75% quarterback (153) and 25% rest (51); PHI week 12 is all quarterback (150); the other two (135) have no attribution
    assert.deepEqual(
      sharesBy(PORTFOLIO, "factor").map((f) => [f.name, f.capital, f.share]),
      [
        ["quarterback", 303, 0.6196],
        ["unattributed", 135, 0.2761],
        ["rest", 51, 0.1043],
      ],
    );
    assert.deepEqual(
      sharesBy(PORTFOLIO, "signal").map((f) => [f.name, f.capital]),
      [
        ["synthesis@v9", 444],
        ["none", 45],
      ],
    );
    assert.deepEqual(
      sharesBy(PORTFOLIO, "venue").map((f) => [f.name, f.share]),
      [["polymarket", 1]],
    );
    assert.deepEqual(
      sharesBy(PORTFOLIO, "settlementSource").map((f) => f.name),
      ["UMA optimistic oracle"],
    );
  });
  void it("largest exposure, top-5 share, HHI and the effective number of bets, by hand", () => {
    // game exposures (largest loss): g2 150, g1 149, g3 90 → shares 0.3856, 0.3830, 0.2314; HHI 0.3489; 1 ÷ HHI = 2.8659
    const c = concentration(PORTFOLIO);
    assert.deepEqual(
      [
        c.games,
        c.largest,
        c.largestShare,
        c.top5Share,
        c.hhi,
        c.effectiveBets,
        c.effectiveBetsIndependent,
      ],
      [3, "g2", 0.3856, 1, 0.3489, 2.8659, 2.8659],
    );
    // PHI's two games correlated at 0.5: 389² ÷ (150² + 149² + 90² + 2 × 150 × 90 × 0.5) = 151321 ÷ 66301 = 2.2823
    const rho = (a: string, b: string) => ([a, b].sort().join() === "g2,g3" ? 0.5 : 0);
    assert.equal(concentration(PORTFOLIO, rho).effectiveBets, 2.2823);
    // fully correlated games are one bet; n equal independent games are n bets
    assert.equal(concentration(PORTFOLIO, () => 1).effectiveBets, 1);
    const equal = [1, 2, 3, 4].map((k) =>
      position({ contractId: `c${String(k)}`, gameId: `e${String(k)}` }),
    );
    assert.deepEqual([concentration(equal).hhi, concentration(equal).effectiveBets], [0.25, 4]);
  });
  void it("very few positions, or none, give honest figures", () => {
    assert.deepEqual(concentration([]), {
      games: 0,
      largest: null,
      largestShare: 0,
      top5Share: 0,
      hhi: 0,
      effectiveBets: 0,
      effectiveBetsIndependent: 0,
    });
    assert.deepEqual([concentration([P1]).hhi, concentration([P1]).effectiveBets], [1, 1]);
    assert.deepEqual(sharesBy([], "factor"), []);
  });
});
