/**
 * D-179 — the restore rule on synthetic live records: a model that rates
 * heavy favourites too low is refused, one that matches the market's
 * favourites is ready, and a short record is refused whatever it shows.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StoredForecast, StoredOutcome } from "../calibration/live.ts";
import {
  MIN_FAVOURITE_GAMES,
  readinessText,
  restoreReadiness,
  type RestoreInput,
} from "./restore-readiness.ts";

const MODEL = { model: "est", version: "1" };

/** `n` games: every fourth an 85% home favourite (17 of 20 win), the rest 60% games (3 of 5 win). */
function record(n: number, favourite: number): RestoreInput {
  const games = Array.from({ length: n }, (_, i) => {
    const fav = i % 4 === 0;
    const k = Math.floor(i / 4);
    return {
      id: `g${String(i)}`,
      kickoffMs: Date.UTC(2026, 8, 10) + i * 3_600_000,
      market: fav ? 0.85 : 0.6,
      model: fav ? favourite : 0.6,
      y: (fav ? k % 20 < 17 : i % 5 < 3) ? (1 as const) : (0 as const),
    };
  });
  const forecasts: StoredForecast[] = (["report", "inactives"] as const).flatMap((decision) =>
    games.map((g) => ({
      model: MODEL.model,
      modelVersion: MODEL.version,
      gameId: g.id,
      season: 2026,
      decision,
      pHomeWin: g.model,
      kickoffMs: g.kickoffMs,
      recordedMs: g.kickoffMs - 3_600_000,
    })),
  );
  const outcomes: StoredOutcome[] = games.map((g) => ({
    gameId: g.id,
    kickoffMs: g.kickoffMs,
    homeWon: g.y,
    closingHomeProb: g.market,
  }));
  const market = new Map(games.map((g) => [g.id, g.market]));
  return {
    forecasts,
    outcomes,
    market: { report: market, inactives: market },
    close: market,
    opts: { seed: 7, resamples: 500 },
  };
}

void describe("restore readiness (D-179)", () => {
  void it("refuses a model that rates heavy favourites too low and scores worse than the market", () => {
    const r = restoreReadiness(record(400, 0.68), MODEL);
    assert.equal(r.ready, false);
    for (const e of r.byDecision) {
      assert.equal(e.favourites, 100);
      assert.ok(e.favouriteBias && e.favouriteBias.hi < 0, "the band is rated too low");
      assert.ok(e.vsMarket && e.vsMarket.mean > 0.002, "and the score is worse");
      assert.deepEqual(
        e.checks.map((c) => c.pass),
        [true, false, false],
      );
    }
    assert.match(readinessText(r), /^Restore check for est@1 \(D-179\): NOT READY/);
    assert.match(readinessText(r), /FAIL {2}heavy favourites rated neither too low nor too high/);
  });

  void it("is ready when the favourites are rated as the market rates them", () => {
    const r = restoreReadiness(record(400, 0.85), MODEL);
    assert.equal(r.ready, true);
    assert.equal(r.byDecision.length, 2, "both decision times are checked");
    assert.match(readinessText(r), /: READY\n/);
  });

  void it("refuses a short record even when nothing in it looks wrong", () => {
    const n = (MIN_FAVOURITE_GAMES - 1) * 4;
    const r = restoreReadiness(record(n, 0.85), MODEL);
    assert.equal(r.byDecision[0].favourites, MIN_FAVOURITE_GAMES - 1);
    assert.equal(r.ready, false);
    assert.deepEqual(
      r.byDecision[0].checks.map((c) => c.pass),
      [false, true, true],
    );
  });

  void it("a model with no record is not ready", () => {
    const r = restoreReadiness(record(400, 0.85), { model: "est", version: "2" });
    assert.equal(r.ready, false);
    assert.equal(r.byDecision[0].games, 0);
    assert.match(readinessText(r), /no data/);
  });
});
