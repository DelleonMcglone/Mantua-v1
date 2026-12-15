import assert from "node:assert/strict";
import test from "node:test";

import { readMarketSwitch, scheduleMarketLeagues } from "./market-switch.ts";

const ids = (value: string | undefined) => readMarketSwitch(value).leagues.map((l) => l.leagueId);

void test("unset or empty is off", () => {
  assert.deepEqual(ids(undefined), []);
  assert.deepEqual(ids(""), []);
  assert.deepEqual(ids(" , "), []);
});

void test("a list opens those leagues and nothing else", () => {
  assert.deepEqual(ids("nba, EPL"), ["nba", "epl"]);
});

void test("all opens every schedule league, and never the NFL", () => {
  const all = ids("all");
  assert.equal(all.length, scheduleMarketLeagues().length);
  assert.ok(all.length >= 14);
  assert.ok(!all.includes("nfl"));
});

void test("the NFL and unknown ids are reported, never opened", () => {
  const sw = readMarketSwitch("nfl,nba,cricket");
  assert.deepEqual(
    sw.leagues.map((l) => l.leagueId),
    ["nba"],
  );
  assert.deepEqual(sw.unknown, ["cricket", "nfl"]);
});
