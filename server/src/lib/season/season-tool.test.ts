/**
 * Task 115 — `mantua_season_analysis` over a fake catalog and fake rows:
 * team resolution, the sections asked for, and the no-pick framing.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { seasonAnalysisTool, type SeasonToolDeps } from "./season-tool.ts";
import type { SeasonRows } from "./season-analysis.ts";

const NOW = new Date("2026-12-10T15:00:00Z");
const team = (key: string, name: string) => ({
  id: key,
  leagueId: "L",
  key,
  name,
  shortName: null,
  abbreviation: key.slice(4),
});
const catalog = {
  listLeagues: () => Promise.resolve([{ id: "L", slug: "nfl", name: "NFL" }]),
  listTeams: () =>
    Promise.resolve([
      team("nfl:KC", "Kansas City Chiefs"),
      team("nfl:DEN", "Denver Broncos"),
      team("nfl:NYG", "New York Giants"),
      team("nfl:NYJ", "New York Jets"),
    ]),
};
const game = (id: string, day: number, home: string, away: string, score: [number, number]) => ({
  providerEventId: id,
  startsAt: new Date(Date.UTC(2026, 9, day, 17)),
  status: "final",
  seasonType: "regular",
  homeTeamKey: home,
  awayTeamKey: away,
  homeTeam: home,
  awayTeam: away,
  homeScore: score[0],
  awayScore: score[1],
});
const rows: SeasonRows = {
  events: [
    game("a", 4, "nfl:KC", "nfl:DEN", [24, 17]),
    game("b", 11, "nfl:DEN", "nfl:KC", [20, 23]),
  ],
  lines: {
    a: [{ observedAt: new Date(Date.UTC(2026, 9, 4, 12)), homeImpliedBps: 6000, spread: "-3" }],
  },
  scoringPlays: {},
  standings: [],
  ledger: [],
};
let seasonsRead: number[] = [];
const deps: SeasonToolDeps = {
  catalog,
  rows: (season) => {
    seasonsRead.push(season);
    return Promise.resolve(rows);
  },
};

void describe("seasonAnalysisTool", () => {
  void it("profiles both teams of a matchup from the current season", async () => {
    seasonsRead = [];
    const out = await seasonAnalysisTool(deps, { team: "Chiefs", opponent: "Broncos" }, NOW);
    assert.equal(out["status"], "ok");
    assert.deepEqual(seasonsRead, [2026]);
    const t = out["team"] as {
      name: string;
      vsMarket: { moneyline: { games: number } };
      trends: { record: unknown };
    };
    assert.equal(t.name, "Kansas City Chiefs");
    assert.equal(t.vsMarket.moneyline.games, 1);
    assert.deepEqual(t.trends.record, { wins: 2, losses: 0, ties: 0 });
    assert.ok(out["opponent"]);
    assert.match(String(out["summary"]), /Denver Broncos: 0-2 this season/);
    assert.match(String(out["use"]), /never a pick/);
    assert.equal(out["finishedGames"], 2);
  });

  void it("returns only the sections asked for", async () => {
    const out = await seasonAnalysisTool(deps, { team: "Chiefs", include: ["playoffs"] }, NOW);
    const t = out["team"] as Record<string, unknown>;
    assert.equal(t["vsMarket"], undefined);
    assert.equal(t["trends"], undefined);
    assert.ok(out["playoffs"]);
    assert.equal(out["track"], undefined);
  });

  void it("relays an ambiguous team instead of guessing", async () => {
    const out = await seasonAnalysisTool(deps, { team: "New York" }, NOW);
    assert.equal(out["status"], "ambiguous");
  });

  void it("rejects input it does not know", async () => {
    await assert.rejects(
      seasonAnalysisTool(deps, { team: "Chiefs", include: ["picks"] }, NOW),
      /invalid input/,
    );
  });
});
