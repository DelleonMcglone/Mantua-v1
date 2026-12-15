import assert from "node:assert/strict";
import test from "node:test";

import type { PublicEvent, PublicSlate } from "../sports/public-slate.ts";
import { withMarketsOnly, withSchedulePrices, type PriceReader } from "./slate-prices.ts";

const event = (id: string, status = "scheduled"): PublicEvent => ({
  providerEventId: id,
  startsAt: 1_797_300_000,
  status,
  home: { key: "epl:1", name: "Home", abbreviation: "HOM" },
  away: { key: "epl:2", name: "Away", abbreviation: "AWY" },
});
const slate = (...events: PublicEvent[]): PublicSlate => ({
  league: "epl",
  provider: "espn",
  delayed: false,
  fetchedAt: 0,
  events,
});
const prices =
  (table: Record<string, number | null>, calls: string[] = []): PriceReader =>
  (id, outcome) => {
    calls.push(`${id}:${String(outcome)}`);
    return Promise.resolve(table[`${id}:${String(outcome)}`] ?? null);
  };
const only = async (s: Promise<PublicSlate>) => {
  const e = (await s).events.at(0);
  assert.ok(e);
  return e;
};

void test("no game with a market: the slate is returned as it is, with no chain read", async () => {
  const calls: string[] = [];
  const s = slate(event("a"));
  assert.equal(await withSchedulePrices(s, new Map(), prices({}, calls)), s);
  assert.deepEqual(calls, []);
});

void test("two markets: the home pool's price, and the away price as its complement", async () => {
  const e = await only(
    withSchedulePrices(slate(event("a")), new Map([["a", [0, 1]]]), prices({ "a:0": 6200 })),
  );
  assert.equal(e.liveOdds, true);
  assert.equal(e.homeWinProbabilityBps, 6200);
  assert.deepEqual(e.marketPrices, { homeBps: 6200, awayBps: 3800 });
});

void test("three markets: each price from its own pool", async () => {
  const e = await only(
    withSchedulePrices(
      slate(event("a")),
      new Map([["a", [0, 1, 2]]]),
      prices({ "a:0": 4700, "a:1": 2500, "a:2": 2900 }),
    ),
  );
  assert.deepEqual(e.marketPrices, { homeBps: 4700, awayBps: 2500, drawBps: 2900 });
});

void test("a soccer game missing one of its three prices shows none", async () => {
  const e = await only(
    withSchedulePrices(
      slate(event("a")),
      new Map([["a", [0, 1, 2]]]),
      prices({ "a:0": 4700, "a:1": 2500 }),
    ),
  );
  assert.equal(e.liveOdds, undefined);
  assert.equal(e.homeWinProbabilityBps, undefined);
  assert.equal(e.marketPrices, undefined);
});

void test("no pool, a failed read, or half a pair: no price, never a default", async () => {
  const none = await only(
    withSchedulePrices(slate(event("a")), new Map([["a", [0, 1]]]), prices({})),
  );
  assert.equal(none.homeWinProbabilityBps, undefined);
  const failed = await only(
    withSchedulePrices(slate(event("a")), new Map([["a", [0, 1]]]), () =>
      Promise.reject(new Error("rpc")),
    ),
  );
  assert.equal(failed.liveOdds, undefined);
  const half = await only(
    withSchedulePrices(slate(event("a")), new Map([["a", [0]]]), prices({ "a:0": 6000 })),
  );
  assert.equal(half.liveOdds, undefined);
});

void test("a finished or called-off game is not read", async () => {
  const calls: string[] = [];
  const s = await withSchedulePrices(
    slate(event("a", "final"), event("b", "postponed"), event("c", "in_progress")),
    new Map([
      ["a", [0, 1]],
      ["b", [0, 1]],
      ["c", [0, 1]],
    ]),
    prices({ "a:0": 9000, "b:0": 5000, "c:0": 7000 }, calls),
  );
  assert.deepEqual(calls, ["c:0"]);
  assert.deepEqual(
    s.events.map((e) => e.liveOdds ?? false),
    [false, false, true],
  );
});

void test("Discover keeps only the games with both side markets, finished ones included", () => {
  const s = slate(event("a"), event("b", "final"), event("c"), event("d"));
  const kept = withMarketsOnly(
    s,
    new Map([
      ["a", [0, 1, 2]],
      ["b", [0, 1]],
      ["c", [0]],
    ]),
  );
  assert.deepEqual(
    kept.events.map((e) => e.providerEventId),
    ["a", "b"],
  );
  assert.equal(kept.league, "epl");
});
