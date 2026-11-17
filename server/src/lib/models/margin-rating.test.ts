import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { marginAt, MARGIN_GRID } from "./margin-rating.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";

const H = 3_600_000;
const W = 7 * 24 * H;
const T0 = Date.parse("2024-09-08T17:00:00Z");
const g = (
  id: string,
  home: string,
  away: string,
  k: number,
  hs: number | null,
  as: number | null,
  neutral = false,
): BenchGame => ({
  gameId: id,
  season: 2024,
  week: 1,
  seasonType: "REG",
  home,
  away,
  kickoffMs: k,
  neutral,
  homeScore: hs,
  awayScore: as,
});
const P = { halfLifeWeeks: 1000, prevWeight: 1, lambda: 1e-6 };

void describe("marginAt (Task 005 margin rating)", () => {
  void it("hand-solvable on neutral ground: A by 10 over B, B by 4 over C → A by 14 over C", () => {
    const games = [
      g("1", "A", "B", T0, 20, 10, true),
      g("2", "B", "C", T0 + W, 14, 10, true),
      g("3", "A", "C", T0 + 2 * W, null, null, true),
    ];
    const m = marginAt(games, games[2], T0 + 2 * W - H, P);
    assert.ok(m !== null && Math.abs(m - 14) < 1e-3, String(m));
  });
  void it("no look-ahead: a game still in play, or later, never enters the fit", () => {
    const games = [g("1", "A", "B", T0, 30, 0), g("2", "A", "B", T0 + 2 * H, null, null)];
    assert.equal(marginAt(games, games[1], T0 + 2 * H - H, P), null); // game 1 ends at T0 + 3.5 h
    const later = [...games, g("3", "B", "A", T0 + W, 50, 0)];
    const before = marginAt(later.slice(0, 2), later[1], T0 + 5 * H, P);
    const withFuture = marginAt(later, later[1], T0 + 5 * H, P);
    assert.equal(before, withFuture);
  });
  void it("a neutral-site forecast carries no home edge; the grid is 12 configurations", () => {
    const games = [
      g("1", "A", "B", T0, 24, 21),
      g("2", "B", "A", T0 + W, 24, 21),
      g("3", "A", "B", T0 + 2 * W, null, null, true),
    ];
    const m = marginAt(games, games[2], T0 + 2 * W - H, P);
    assert.ok(m !== null && Math.abs(m) < 1e-3, String(m)); // each won at home by 3: equal teams, home edge 3
    assert.equal(MARGIN_GRID.length, 12);
  });
});
