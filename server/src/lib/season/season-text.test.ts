/**
 * Task 115 — the brief's season paragraph: every figure with its games and
 * label, and never a pick.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { seasonContextText, teamSeasonProfile } from "./season-text.ts";
import { seasonGame, week } from "./fixtures.ts";

const games = Array.from({ length: 8 }, (_, n) =>
  seasonGame({
    id: `g${String(n)}`,
    at: week(n),
    home: "nfl:KC",
    away: n % 2 ? "nfl:DEN" : "nfl:LV",
    score: n === 7 ? [10, 20] : [27, 17],
    bps: 6000,
    spread: -3,
    turnovers: [1, 2],
  }),
);

void describe("seasonContextText", () => {
  const kc = teamSeasonProfile("Kansas City Chiefs", "nfl:KC", games, {
    seed: 2,
    conference: "AFC",
    asOf: "2026-12-09T12:00:00.000Z",
  });
  const den = teamSeasonProfile("Denver Broncos", "nfl:DEN", games, null);

  void it("states record, price, spread, turnovers, form and seed with their samples", () => {
    const text = seasonContextText(kc, den);
    assert.match(text, /Kansas City Chiefs: 7-1 this season/);
    assert.match(
      text,
      /2\.2 wins above the closing prices' 4\.8 over 8 games \(within the noise\)/,
    );
    assert.match(text, /covered 7 of 8 on the closing spread \(covered more often\)/);
    assert.match(text, /turnover margin \+1\.0 a game over 8 games/);
    assert.match(text, /AFC seed 2 in the standings of Dec 9/);
    assert.match(text, /Denver Broncos: 1-3 this season/);
  });

  void it("never words a figure as a pick", () => {
    const text = seasonContextText(kc, den);
    assert.doesNotMatch(text, /\b(will win|will cover|edge|lock|bet on|take the)\b/i);
    assert.match(text, /past games, not a forecast/);
  });

  void it("says so when a team has no finished games stored", () => {
    const none = teamSeasonProfile("Houston Texans", "nfl:HOU", games, null);
    assert.match(
      seasonContextText(none, den),
      /Houston Texans: no finished games of this season are stored/,
    );
  });

  void it("says level, not 0.0 below, when the wins above round to nothing", () => {
    const even = [
      seasonGame({ id: "x", home: "nfl:KC", away: "nfl:DEN", score: [20, 10], bps: 9000 }),
      seasonGame({ id: "y", home: "nfl:KC", away: "nfl:DEN", score: [10, 20], bps: 1000 }),
    ];
    const p = teamSeasonProfile("Kansas City Chiefs", "nfl:KC", even, null);
    assert.match(seasonContextText(p, p), /level with the closing prices' 1\.0 over 2 games/);
  });
});
