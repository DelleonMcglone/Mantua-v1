import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { favouriteBand, favouriteSide, MIN_SEGMENT_N, segmentScores } from "./segments.ts";
import { driftAlert, rollingWindows, type TimedPair } from "./rolling.ts";
import { calibrationVerdict, MIN_GAMES_FOR_VERDICT } from "./verdict.ts";
import { seededRandom } from "./random.ts";

const rnd = seededRandom(11);
const games = Array.from({ length: 600 }, (_, i): TimedPair => {
  const p = 0.2 + 0.6 * rnd();
  return { p, y: rnd() < p ? 1 : 0, season: 2021 + Math.floor(i / 300), kickoffMs: i };
});

void describe("segments (Task 006)", () => {
  void it("favourite band is the forecast's own favourite probability", () => {
    assert.equal(favouriteBand(0.55), "50–60");
    assert.equal(favouriteBand(0.25), "70–80");
    assert.equal(favouriteBand(0.85), "80+");
    assert.equal(favouriteBand(0.5), "50–60");
    assert.equal(favouriteSide(0.4), "away favourite");
    assert.equal(favouriteSide(0.5), "even");
  });
  void it("one line per segment in the given order; small segments flagged, never dropped; empty ones kept with n 0", () => {
    const s = segmentScores(games, (g) => String(g.season), ["2021", "2022", "2023"]);
    assert.deepEqual(
      s.map((x) => [x.name, x.n]),
      [
        ["2021", 300],
        ["2022", 300],
        ["2023", 0],
      ],
    );
    assert.equal(s[2].brier, null);
    const few = segmentScores(games.slice(0, 5), () => "all");
    assert.equal(few[0].small, true);
    assert.equal(few[0].slope, null); // no slope fitted below MIN_SEGMENT_N
    assert.equal(MIN_SEGMENT_N, 30);
  });
  void it("rows a key maps to null are left out of every segment", () => {
    const s = segmentScores(games, (g) => (g.season === 2021 ? "a" : null));
    assert.equal(s.length, 1);
    assert.equal(s[0].n, 300);
  });
});

void describe("rolling windows and the drift alert", () => {
  void it("non-overlapping windows in kickoff order, each labelled with the season of its last game", () => {
    const w = rollingWindows(games, 100);
    assert.equal(w.length, 6);
    assert.equal(w[0].n, 100);
    assert.equal(w[2].season, 2021);
    assert.equal(w[3].season, 2022);
    assert.ok(w.every((x) => x.brier !== null && x.ece !== null));
  });
  void it("a trailing partial window is kept only when it has at least half a window", () => {
    assert.equal(rollingWindows(games.slice(0, 140), 100).length, 1);
    assert.equal(rollingWindows(games.slice(0, 160), 100).length, 2);
  });
  const win = (slope: number | null, ece: number) => ({
    index: 0,
    season: 2021,
    n: 100,
    brier: 0.2,
    ece,
    slope,
    endKickoffMs: 0,
  });
  const base = { slope: 1, ece: 0.03 };
  void it("alerts after three consecutive breaches, by slope or by ECE", () => {
    const d = driftAlert(
      [win(1, 0.03), win(1.6, 0.03), win(1, 0.09), win(0.4, 0.03), win(1, 0.03)],
      base,
    );
    assert.equal(d.alert, true);
    assert.equal(d.firstAlertWindow, 3);
    assert.deepEqual(d.breaches, [false, true, true, true, false]);
  });
  void it("a window in band resets the count; a window with no slope is not a breach", () => {
    const d = driftAlert(
      [win(1.6, 0.03), win(1.6, 0.03), win(1, 0.03), win(null, 0.03), win(1.6, 0.03)],
      base,
    );
    assert.equal(d.alert, false);
    assert.equal(d.firstAlertWindow, null);
  });
});

void describe("calibration verdict", () => {
  const ci = (lo: number, hi: number) => [lo, hi] as [number, number];
  void it("insufficient data below the minimum, whatever the interval says", () => {
    assert.equal(
      calibrationVerdict(MIN_GAMES_FOR_VERDICT - 1, ci(0.2, 0.4), ci(-0.1, 0.1)).verdict,
      "insufficient data",
    );
    assert.equal(calibrationVerdict(500, null, null).verdict, "insufficient data");
  });
  void it("slope interval entirely below 1 → overconfident; entirely above 1 → underconfident; else well calibrated", () => {
    assert.equal(calibrationVerdict(500, ci(0.6, 0.9), ci(-0.1, 0.1)).verdict, "overconfident");
    assert.equal(calibrationVerdict(500, ci(1.1, 1.4), ci(-0.1, 0.1)).verdict, "underconfident");
    assert.equal(calibrationVerdict(500, ci(0.9, 1.2), ci(-0.1, 0.1)).verdict, "well calibrated");
  });
  void it("the intercept is a separate flag: above 0 the forecasts under-rate the home side", () => {
    assert.equal(calibrationVerdict(500, ci(0.9, 1.2), ci(0.05, 0.3)).homeBias, "under-rates home");
    assert.equal(
      calibrationVerdict(500, ci(0.9, 1.2), ci(-0.3, -0.05)).homeBias,
      "over-rates home",
    );
    assert.equal(calibrationVerdict(500, ci(0.9, 1.2), ci(-0.1, 0.1)).homeBias, null);
  });
});
