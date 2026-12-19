import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { nflStandings } from "./nfl-tiebreak.ts";
import {
  analyseDivision,
  buildDivision,
  D_PRACTICAL,
  targetScores,
  type ReferenceRank,
} from "./playoff-division-study.ts";
import type { Forecast } from "./playoff-odds-study.ts";
import { NFL_TEAMS, splitSeason, type ScheduleRow } from "./playoff-sim-input.ts";

/**
 * These tests use made-up forecasts, and the 2020 season for the builder.
 * No test reads a 2001–2005 game or the reference standings for them.
 */

function season2020(): ScheduleRow[] {
  const [head, ...lines] = readFileSync(
    join(import.meta.dirname, "fixtures/nfl-regular-season-games-2020-2025.csv"),
    "utf8",
  )
    .trim()
    .split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replaceAll('"', ""));
  const out: ScheduleRow[] = [];
  for (const line of lines) {
    const cells = line.split(",").map((c) => c.replaceAll('"', ""));
    const g = Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
    if (g["season"] !== "2020") continue;
    const key = (t: string) => `nfl:${t === "JAX" ? "JAC" : t}`;
    out.push({
      gameId: g["game_id"],
      season: 2020,
      week: Number(g["week"]),
      seasonType: "REG",
      homeTeamKey: key(g["home_team"]),
      awayTeamKey: key(g["away_team"]),
      kickoffMs: Date.parse(`${g["gameday"]}T18:00:00Z`),
      neutral: g["location"] === "Neutral",
      homeScore: Number(g["home_score"]),
      awayScore: Number(g["away_score"]),
    });
  }
  return out;
}

void test("buildDivision: outcomes from the reference, with the engine and field checks (2020)", () => {
  const rows = season2020();
  const final = nflStandings(NFL_TEAMS, splitSeason(rows).played);
  const ref = new Map<string, ReferenceRank>(
    final.map((s) => [s.id, { divisionRank: s.divisionRank, conferenceRank: s.conferenceRank }]),
  );
  const field = new Set(final.filter((s) => s.conferenceRank <= 6).map((s) => s.id));
  const cfg = { seasons: [2020], weeks: [12], sims: 300 };
  const b = buildDivision(
    new Map([[2020, rows]]),
    new Map([[2020, ref]]),
    new Map([[2020, field]]),
    cfg,
  );
  assert.equal(b.forecasts.length, 32);
  assert.equal(b.forecasts.filter((f) => f.outcome.division === 1).length, 8);
  assert.equal(b.forecasts.filter((f) => f.outcome.topSeed === 1).length, 2);
  assert.equal(b.forecasts.filter((f) => f.outcome.playoffs === 1).length, 12);
  assert.deepEqual(b.checks, [
    {
      season: 2020,
      engineAgrees: true,
      engineDiffers: [],
      fieldAgrees: true,
      referenceOnly: [],
      actualOnly: [],
    },
  ]);
  // one division winner a division, one top seed a conference
  const sum = (pick: (f: Forecast) => number) => b.forecasts.reduce((s, f) => s + pick(f), 0);
  assert.ok(Math.abs(sum((f) => f.elo.division) - 8) < 1e-9);
  assert.ok(Math.abs(sum((f) => f.even.topSeed) - 2) < 1e-9);
  assert.ok(Math.abs(sum((f) => f.elo.playoffs) - 12) < 1e-9);

  // a reference that names another division winner is used for the outcome and reported
  const winner = final.find((s) => s.divisionRank === 1 && s.conferenceRank > 1);
  const second = final.find((s) => s.division === winner?.division && s.divisionRank === 2);
  assert.ok(winner && second);
  const swapped = new Map(ref);
  swapped.set(winner.id, { ...rank(ref, winner.id), divisionRank: 2 });
  swapped.set(second.id, { ...rank(ref, second.id), divisionRank: 1 });
  const c = buildDivision(
    new Map([[2020, rows]]),
    new Map([[2020, swapped]]),
    new Map([[2020, field]]),
    cfg,
  );
  assert.equal(c.checks[0].engineAgrees, false);
  assert.deepEqual(c.checks[0].engineDiffers, [winner.id, second.id].sort());
  assert.equal(c.forecasts.find((f) => f.team === second.id)?.outcome.division, 1);

  // an incomplete reference or a field of the wrong size is refused
  const short = new Map(ref);
  short.delete(winner.id);
  assert.throws(() =>
    buildDivision(new Map([[2020, rows]]), new Map([[2020, short]]), new Map([[2020, field]]), cfg),
  );
  assert.throws(() =>
    buildDivision(
      new Map([[2020, rows]]),
      new Map([[2020, ref]]),
      new Map([[2020, new Set([winner.id])]]),
      cfg,
    ),
  );
});

function rank(ref: ReadonlyMap<string, ReferenceRank>, id: string): ReferenceRank {
  const r = ref.get(id);
  if (!r) throw new Error(id);
  return r;
}

/** 640 forecasts in 8 clusters over four seasons; the hit rate of each group varies a little by cluster. */
function fake(elo: [number, number], even: [number, number]): Forecast[] {
  const out: Forecast[] = [];
  for (let c = 0; c < 8; c += 1) {
    const season = 2002 + (c % 4);
    const conference = c < 4 ? "AFC" : "NFC";
    const teams = NFL_TEAMS.filter((t) => t.conference === conference);
    const add = (group: 0 | 1, n: number, yes: number) => {
      for (let j = 0; j < n; j += 1) {
        const y = (j < yes ? 1 : 0);
        const of = (p: [number, number]) => ({
          playoffs: p[group],
          division: p[group],
          topSeed: p[group],
        });
        out.push({
          season,
          week: 9,
          team: teams[out.length % teams.length].id,
          conference,
          cluster: `${String(season)}:${conference}`,
          elo: of(elo),
          even: of(even),
          outcome: { playoffs: y, division: y, topSeed: y },
        });
      }
    };
    add(0, 60, 5 + ((c * 3) % 3));
    add(1, 20, 13 + ((c * 2) % 3));
  }
  return out;
}

void test("analyseDivision: a clearly better model is 'elo better' on both targets, Holm-adjusted", () => {
  const a = analyseDivision(fake([0.1, 0.7], [0.25, 0.25]), 600);
  assert.equal(a.h1.target, "division");
  assert.equal(a.h2.target, "topSeed");
  assert.equal(a.h1.verdict, "elo better");
  assert.equal(a.h2.verdict, "elo better");
  assert.equal(a.h1.seasonsBelowZero, 4);
  assert.ok(a.h1.adjustedP >= a.h1.diff.p && a.h2.adjustedP >= a.h2.diff.p);
  assert.equal(a.h1.practical, D_PRACTICAL.division);
  assert.equal(a.h2.practical, 0.00117);
  assert.equal(a.h1.diff.clusters, 8);
  assert.equal(a.h1ByDivisionCluster.n, 640);
  assert.equal(a.overall.division.n, 640);
  assert.equal(a.byWeek.length, 1);
  assert.equal(a.bySeason.length, 4);
});

void test("analyseDivision: the same model is inconclusive, a worse one is 'elo worse', too few seasons is not 'better'", () => {
  assert.equal(analyseDivision(fake([0.25, 0.25], [0.25, 0.25]), 300).h1.verdict, "inconclusive");
  assert.equal(analyseDivision(fake([0.9, 0.05], [0.25, 0.25]), 300).h1.verdict, "elo worse");
  assert.equal(analyseDivision(fake([0.1, 0.7], [0.25, 0.25]), 300, 5).h1.verdict, "inconclusive");
});

void test("targetScores: the base rate is the target's own", () => {
  const f = fake([0.1, 0.7], [0.25, 0.25]);
  const d = targetScores(f, "division");
  const t = targetScores(f, "topSeed");
  const y = f.reduce((s, x) => s + x.outcome.division, 0) / f.length;
  assert.ok(Math.abs(d.brier.baseRate - (y * 0.75 ** 2 + (1 - y) * 0.25 ** 2)) < 1e-12);
  assert.ok(Math.abs(t.brier.baseRate - (y * (15 / 16) ** 2 + (1 - y) * (1 / 16) ** 2)) < 1e-12);
  assert.ok(d.brier.elo < d.brier.even);
});
