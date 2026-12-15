import assert from "node:assert/strict";
import test from "node:test";

import { planScheduleMarkets, type PlanGame } from "./market-plan.ts";
import { takeNewMarkets } from "./market-run.ts";

const NOW = 1_797_300_000;
const EPL = { leagueId: "epl", sportId: "soccer" } as const;
const game = (id: string, hours: number): PlanGame => ({
  providerEventId: id,
  status: "scheduled",
  startsAtSeconds: NOW + hours * 3600,
  timeTbd: false,
  homeAbbreviation: "HOM",
  awayAbbreviation: "AWY",
  seasonType: "regular",
  lineHomeBps: 4500,
  lineDrawBps: 2700,
  lineAtSeconds: NOW,
});
const planned = planScheduleMarkets([game("a", 2), game("b", 4), game("c", 6)], EPL, NOW).planned;
const games = (ms: { providerEventId: string }[]) => ms.map((m) => m.providerEventId).join("");

void test("a budget of zero, the switch off, takes nothing", () => {
  const { take, deferred } = takeNewMarkets(planned, new Set(), 0);
  assert.equal(take.length, 0);
  assert.equal(deferred, 9);
});

void test("whole games only: a soccer game never opens two of its three", () => {
  const { take, deferred } = takeNewMarkets(planned, new Set(), 5);
  assert.equal(games(take), "aaa");
  assert.equal(deferred, 6);
});

void test("soonest first, and a game that does not fit holds back the later ones", () => {
  const { take } = takeNewMarkets(planned, new Set(), 6);
  assert.equal(games(take), "aaabbb");
});

void test("markets that exist do not use the budget and are not sent again", () => {
  const done = new Set(planned.slice(0, 3).map((m) => m.marketId.toUpperCase().toLowerCase()));
  const { take, deferred } = takeNewMarkets(planned, done, 3);
  assert.equal(games(take), "bbb");
  assert.equal(deferred, 3);
});

void test("a game left half made is finished: only its missing market is sent", () => {
  const first = planned.at(0);
  assert.ok(first);
  const { take } = takeNewMarkets(planned, new Set([first.marketId.toLowerCase()]), 2);
  assert.deepEqual(
    take.map((m) => [m.providerEventId, m.outcomeIndex]),
    [
      ["a", 1],
      ["a", 2],
    ],
  );
});
