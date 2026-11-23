/**
 * Task 030 — the source readers and entity linking, on recorded fixtures.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { link, parseCrosswalk } from "./linking.ts";
import { espnInjuryRecords, espnNewsRecords } from "./records/espn.ts";
import { nflverseInjuryRecords } from "./records/nflverse.ts";
import { sportradarInjuryRecords, sportradarTransactionRecords } from "./records/sportradar.ts";
import { fixtureCrosswalk, fixtureGames, fixtureJson, fixtureText, NOW } from "./research-fake.ts";
import { wordCount } from "./excerpt.ts";

test("ESPN news keeps headline and description only, with athlete and team hints", () => {
  const recs = espnNewsRecords(fixtureJson("espn-news.json"), NOW);
  assert.ok(recs.length >= 8);
  for (const r of recs) {
    assert.equal(r.tier, "established");
    assert.ok(r.text.length <= 601, "never a full article");
    assert.ok(r.url?.startsWith("https://www.espn.com/"));
    assert.ok(r.publishedMs > 0 && r.revision.length > 0);
  }
  assert.ok(recs.some((r) => r.hints.teams.length > 0));
});

test("ESPN news marked premium keeps only its headline (paywalled)", () => {
  const p = fixtureJson("espn-news.json") as { articles: Record<string, unknown>[] };
  const first: Record<string, unknown> = { ...p.articles[0], premium: true };
  const [r] = espnNewsRecords({ articles: [first] }, NOW);
  assert.ok(r.paywalled);
  assert.equal(r.text, String(first["headline"]));
});

test("ESPN injuries give one record per non-active player with status and date", () => {
  const recs = espnInjuryRecords(fixtureJson("espn-injuries.json"), NOW);
  assert.equal(recs.length, 20);
  const beck = recs.find((r) => r.hints.names.includes("Carson Beck"));
  assert.equal(beck?.status, "Out");
  assert.deepEqual(beck.hints.teams, ["ARI"]);
  assert.equal(beck.hints.espnAthleteIds.length, 1);
  assert.equal(beck.publishedMs, Date.parse("2026-11-23T15:17Z"));
});

test("Sportradar injuries and transactions become official records", () => {
  const inj = sportradarInjuryRecords(fixtureJson("sportradar-injuries.json"), NOW);
  assert.equal(inj.length, 2);
  assert.ok(inj.every((r) => r.tier === "official"));
  assert.match(
    inj[1]?.text ?? "",
    /Caleb Williams \(QB, CHI\) game status: Questionable \(Ankle\)/,
  );
  const tx = sportradarTransactionRecords(fixtureJson("sportradar-transactions.json"), NOW);
  assert.equal(tx.length, 1);
  assert.equal(tx[0]?.status, "Injured Reserve");
  assert.deepEqual(tx[0]?.hints.teams, ["BAL"]);
});

test("the nflverse report gives official records timed by the report rule", () => {
  const recs = nflverseInjuryRecords(fixtureText("injuries.csv"), fixtureGames(), NOW);
  const beck = recs.find((r) => r.hints.gsisIds.includes("00-0041561"));
  assert.equal(beck?.status, "Questionable");
  assert.ok(recs.every((r) => r.tier === "official" && r.publishedMs < NOW));
  assert.ok(recs.every((r) => wordCount(r.text) < 40));
});

test("ids link to GSIS ids and the team's next game", () => {
  const cw = fixtureCrosswalk();
  const games = fixtureGames();
  const beck = espnInjuryRecords(fixtureJson("espn-injuries.json"), NOW).find((r) =>
    r.hints.names.includes("Carson Beck"),
  );
  assert.ok(beck);
  const l = link(beck, cw, games);
  assert.deepEqual(l.entities.playerIds, ["00-0041561"]);
  assert.deepEqual(l.entities.teamKeys, ["nfl:ARI"]);
  assert.deepEqual(l.entities.gameIds, ["2026_12_WAS_ARI"]);
  const [lamar] = sportradarTransactionRecords(fixtureJson("sportradar-transactions.json"), NOW);
  assert.ok(lamar);
  assert.deepEqual(link(lamar, cw, games).entities.playerIds, ["00-0034796"]);
});

test("a common name links only with a team; otherwise it stays unconfirmed", () => {
  const roster = [
    "season,week,team,position,full_name,gsis_id,espn_id,sportradar_id,status",
    "2026,11,CHI,QB,Caleb Williams,00-0039918,4431611,sr-1,ACT",
    "2026,11,ATL,LB,Josh Williams,00-1,1,sr-2,ACT",
    "2026,11,BUF,LB,Josh Williams,00-2,2,sr-3,ACT",
  ].join("\n");
  const cw = parseCrosswalk(roster);
  const base = espnNewsRecords(fixtureJson("espn-news.json"), NOW)[0];
  assert.ok(base);
  const rec = (names: string[], teams: string[]) => ({
    ...base,
    hints: { ...base.hints, espnAthleteIds: [], names, teams },
  });
  assert.deepEqual(link(rec(["Josh Williams"], []), cw, []).unconfirmed, ["Josh Williams"]);
  assert.deepEqual(link(rec(["Josh Williams"], ["BUF"]), cw, []).entities.playerIds, ["00-2"]);
  assert.deepEqual(link(rec(["Caleb Williams"], []), cw, []).unconfirmed, ["Caleb Williams"]);
});

test("a name whose id linked is not unconfirmed, even when the roster spells it differently", () => {
  const roster = [
    "season,week,team,position,full_name,gsis_id,espn_id,sportradar_id,status",
    "2026,11,CIN,DB,Daxton Hill,00-9,4362087,sr-9,ACT",
  ].join("\n");
  const base = espnNewsRecords(fixtureJson("espn-news.json"), NOW)[0];
  assert.ok(base);
  const rec = {
    ...base,
    hints: { ...base.hints, espnAthleteIds: ["4362087"], names: ["Dax Hill"], teams: ["CIN"] },
  };
  const l = link(rec, parseCrosswalk(roster), []);
  assert.deepEqual(l.entities.playerIds, ["00-9"]);
  assert.deepEqual(l.unconfirmed, []);
  const unknownId = { ...rec, hints: { ...rec.hints, espnAthleteIds: ["999"] } };
  assert.deepEqual(
    link(unknownId, parseCrosswalk(roster), []).entities.playerIds,
    [],
    "a nickname alone does not link",
  );
});
