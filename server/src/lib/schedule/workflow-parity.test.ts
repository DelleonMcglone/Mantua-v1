import assert from "node:assert/strict";
import test from "node:test";
import { LEAGUE_REGISTRY } from "./registry.ts";
import { readMarketSwitch } from "./market-switch.ts";
import { planScheduleMarkets, LINE_MAX_AGE_SECONDS } from "./market-plan.ts";
import { decideScheduleSettlement } from "./market-settle.ts";
import { ruleSetForSport } from "../settlement-rules/rulebook.ts";
import { validateLegs, type LegCandidate } from "../combos/combo-rules.ts";
import { valuePosition, paperAnalytics } from "../paper/paper-core.ts";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://localhost/test";
process.env.PRIVY_APP_ID ??= "test";
process.env.PRIVY_APP_SECRET ??= "test";
const { scheduleSides } = await import("../paper/paper-store.ts");
const { CHAT_SCHEDULE_LEAGUES } = await import("./chat-schedule.ts");
const { planMarkets, decideSettlement } = await import("../sports/ingest.ts");

const now = 1_800_000_000;
const soccer = ["mls", "epl", "laliga", "bundesliga", "seriea", "ligue1", "ligamx", "ucl", "uel"];
const expected = ["nfl", "nba", "wnba", "mlb", "nhl", "ncaaf", "ncaam", "ncaaw", ...soccer];

test("workflow inventory covers the reviewed competitions and defaults to no schedule openings", () => {
  assert.deepEqual(LEAGUE_REGISTRY.map((l) => l.leagueId).sort(), [...expected].sort());
  assert.deepEqual(readMarketSwitch(undefined).leagues, []);
});

for (const league of LEAGUE_REGISTRY) {
  const id = league.leagueId;
  const draw = soccer.includes(id);
  const game = {
    providerEventId: "401800001",
    status: "scheduled",
    startsAtSeconds: now + 3600,
    timeTbd: false,
    homeAbbreviation: "AAA",
    awayAbbreviation: "BBB",
    seasonType: "regular",
    lineHomeBps: 4500,
    lineDrawBps: draw ? 2500 : null,
    lineAtSeconds: now,
  };
  test(`${id} schedule, chat, paper sides, opening plan and settlement agree`, () => {
    const sides = scheduleSides(id, game);
    const enabled = readMarketSwitch(id).leagues.map((l) => l.leagueId);
    assert.equal(CHAT_SCHEDULE_LEAGUES.includes(id), id !== "nfl");
    if (id === "nfl") {
      assert.deepEqual(enabled, []);
      assert.deepEqual(sides, {});
      assert.equal(ruleSetForSport(null), "nfl-moneyline");
      const event = {
        providerEventId: game.providerEventId,
        league: id,
        status: "scheduled",
        startsAt: game.startsAtSeconds,
        home: { providerId: "1", key: "nfl:KC", name: "KC", abbreviation: "KC" },
        away: { providerId: "2", key: "nfl:LV", name: "LV", abbreviation: "LV" },
        homeWinProbabilityBps: game.lineHomeBps,
      } as const;
      assert.equal(planMarkets(event, now).length, 2);
      const tie = { ...event, status: "final", homeScore: 7, awayScore: 7 } as const;
      assert.equal(decideSettlement(tie, false).kind, "void");
      assert.equal(decideSettlement(tie, true).kind, "wait");
      return;
    }
    assert.deepEqual(enabled, [id]);
    assert.equal(
      ruleSetForSport(league.sportId),
      draw ? "schedule-soccer-90" : "schedule-played-to-winner",
    );
    const plan = planScheduleMarkets([game], league, now);
    assert.equal(plan.planned.length, draw ? 3 : 2);
    assert.equal(sides.threeWay, draw);
    assert.deepEqual(
      plan.planned.map((m) => Math.round(m.openingProbability * 10000)),
      draw ? [4500, 3000, 2500] : [4500, 5500],
    );
    assert.deepEqual(sides.lineBps, { 0: 4500, 1: draw ? 3000 : 5500, 2: draw ? 2500 : null });
    const missing = { ...game, lineHomeBps: null };
    assert.equal(planScheduleMarkets([missing], league, now).skipped.no_line, 1);
    assert.deepEqual(scheduleSides(id, missing).lineBps, { 0: null, 1: null, 2: null });
    assert.equal(
      planScheduleMarkets([{ ...game, lineAtSeconds: now - LINE_MAX_AGE_SECONDS - 1 }], league, now)
        .skipped.stale_line,
      1,
    );
    const final = { ...game, status: "final", homeScore: 1, awayScore: 1, finalDetail: null };
    const settle = (status: string, stale = false) =>
      decideScheduleSettlement({ ...final, status }, league.sportId, stale);
    assert.equal(settle("postponed").kind, "void");
    assert.equal(settle("postponed", true).kind, "wait");
    assert.equal(settle("final", true).kind, "wait");
    const result = settle("final");
    if (draw) {
      assert.equal(result.kind, "resolve");
      assert.equal(result.winningOutcomeIndex, 2);
    } else assert.equal(result.kind, "wait");
  });

  test(`${id} combo allowlist and paper portfolio valuation`, () => {
    const legs: LegCandidate[] = ["A", "B"].map((teamName, i) => ({
      marketId: i === 0 ? "0xa" : "0xb",
      providerEventId: String(i),
      league: id,
      teamName,
      opponentName: `Opponent${String(i)}`,
      outcomeIndex: 0,
      kickoffAt: now + 3600,
      marketState: "OPEN",
      eventStatus: "scheduled",
      priceBps: 5000,
      playoffs: false,
    }));
    const opts = { maxLegs: 4, nowSeconds: now };
    assert.deepEqual(validateLegs(legs, { ...opts, allowedLeagues: [id] }), []);
    assert.ok(
      validateLegs(legs, { ...opts, allowedLeagues: [id === "nfl" ? "nba" : "nfl"] }).some(
        (v) => v.code === "league_not_allowed",
      ),
    );
    const position = valuePosition(
      {
        id: "p",
        providerEventId: game.providerEventId,
        league: id,
        outcomeIndex: draw ? 2 : 0,
        outcomeLabel: draw ? "Draw" : "Home",
        eventStartsAt: new Date(game.startsAtSeconds * 1000).toISOString(),
        marketId: null,
        contracts: 10,
        costUsdc: 4,
        entryPriceBps: 4000,
        status: "open",
        realizedPnlUsdc: 0,
        won: null,
        settlementUsdc: null,
        settledAt: null,
      },
      { bps: 5000, source: "reference" },
    );
    assert.equal(position.league, id);
    assert.equal(
      paperAnalytics({ startingUsdc: 100, cashUsdc: 96 }, [position], []).equityUsdc,
      101,
    );
  });
}
