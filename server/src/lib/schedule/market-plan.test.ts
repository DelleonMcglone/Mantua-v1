import assert from "node:assert/strict";
import test from "node:test";

import { computeMarketId } from "../market-id.ts";
import {
  DRAW_OUTCOME_INDEX,
  LINE_MAX_AGE_SECONDS,
  PLAN_HORIZON_SECONDS,
  planScheduleMarkets,
  type PlanGame,
} from "./market-plan.ts";

const NOW = 1_797_300_000;
const NBA = { leagueId: "nba", sportId: "basketball" } as const;
const EPL = { leagueId: "epl", sportId: "soccer" } as const;

const game = (over: Partial<PlanGame> = {}): PlanGame => ({
  providerEventId: "401800001",
  status: "scheduled",
  startsAtSeconds: NOW + 6 * 3600,
  timeTbd: false,
  homeAbbreviation: "BOS",
  awayAbbreviation: "NYK",
  seasonType: "regular",
  lineHomeBps: 7132,
  lineDrawBps: null,
  lineAtSeconds: NOW - 600,
  ...over,
});

void test("a game with a line gets two markets that open summing to one", () => {
  const plan = planScheduleMarkets([game()], NBA, NOW);
  assert.equal(plan.games, 1);
  assert.deepEqual(
    plan.planned.map((m) => [m.outcomeIndex, m.label, m.openingProbability]),
    [
      [0, "BOS to win", 0.7132],
      [1, "NYK to win", 0.2868],
    ],
  );
  assert.equal(plan.planned[0]?.league, "nba");
  assert.equal(plan.planned[0]?.kickoffTimestamp, NOW + 6 * 3600);
  assert.equal(plan.planned[0]?.playoffs, false);
});

void test("a soccer game gets three: home, away and the draw", () => {
  const plan = planScheduleMarkets(
    [
      game({
        homeAbbreviation: "BRE",
        awayAbbreviation: "WOL",
        lineHomeBps: 4800,
        lineDrawBps: 2600,
      }),
    ],
    EPL,
    NOW,
  );
  assert.deepEqual(
    plan.planned.map((m) => [m.outcomeIndex, m.label]),
    [
      [0, "BRE to win"],
      [1, "WOL to win"],
      [DRAW_OUTCOME_INDEX, "Draw"],
    ],
  );
  const total = plan.planned.reduce((sum, m) => sum + m.openingProbability, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});

void test("no line means no market, never an even price", () => {
  const plan = planScheduleMarkets([game({ lineHomeBps: null, lineAtSeconds: null })], NBA, NOW);
  assert.equal(plan.planned.length, 0);
  assert.equal(plan.skipped.no_line, 1);
});

void test("a soccer game with no draw price gets no market at all", () => {
  const plan = planScheduleMarkets([game({ lineDrawBps: null })], EPL, NOW);
  assert.equal(plan.planned.length, 0);
  assert.equal(plan.skipped.no_draw_price, 1);
});

void test("a line read too long ago does not open a market", () => {
  const old = game({ lineAtSeconds: NOW - LINE_MAX_AGE_SECONDS - 1 });
  assert.equal(planScheduleMarkets([old], NBA, NOW).skipped.stale_line, 1);
  const edge = game({ lineAtSeconds: NOW - LINE_MAX_AGE_SECONDS });
  assert.equal(planScheduleMarkets([edge], NBA, NOW).games, 1);
});

void test("started, finished, far-off and unannounced games are skipped, each for its reason", () => {
  const plan = planScheduleMarkets(
    [
      game({ providerEventId: "1", status: "in_progress" }),
      game({ providerEventId: "2", status: "final" }),
      game({ providerEventId: "3", startsAtSeconds: NOW }),
      game({ providerEventId: "4", startsAtSeconds: NOW + PLAN_HORIZON_SECONDS + 1 }),
      game({ providerEventId: "5", timeTbd: true }),
      game({ providerEventId: "6", homeAbbreviation: " " }),
      game({ providerEventId: "7", status: "postponed" }),
    ],
    NBA,
    NOW,
  );
  assert.equal(plan.planned.length, 0);
  assert.deepEqual(plan.skipped, {
    not_scheduled: 3,
    started: 1,
    beyond_horizon: 1,
    time_not_announced: 1,
    no_line: 0,
    stale_line: 0,
    no_draw_price: 0,
    no_team_label: 1,
  });
});

void test("ids are the standard market ids, so a second run plans the same markets", () => {
  const first = planScheduleMarkets([game()], NBA, NOW, { chainId: 5042 });
  const again = planScheduleMarkets([game()], NBA, NOW + 60, { chainId: 5042 });
  assert.deepEqual(
    first.planned.map((m) => m.marketId),
    again.planned.map((m) => m.marketId),
  );
  assert.equal(
    first.planned[1]?.marketId,
    computeMarketId({
      providerEventId: "401800001",
      marketType: "moneyline",
      outcomeIndex: 1,
      chainId: 5042,
    }),
  );
});

void test("a postseason game carries the playoff label", () => {
  const plan = planScheduleMarkets([game({ seasonType: "postseason" })], NBA, NOW);
  assert.equal(plan.planned[0]?.playoffs, true);
});

void test("a two-way league ignores a stray draw price", () => {
  const plan = planScheduleMarkets([game({ lineDrawBps: 500 })], NBA, NOW);
  assert.equal(plan.planned.length, 2);
  assert.equal(plan.planned[1]?.openingProbability, 0.2868);
});
