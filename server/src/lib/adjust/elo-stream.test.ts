import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { eloStream, type EloStreamParams } from "./elo-stream.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";

const H = 3_600_000;
const D = 24 * H;
const T0 = Date.parse("2023-09-10T17:00:00Z");
const g = (
  id: string,
  season: number,
  home: string,
  away: string,
  kickoffMs: number,
  hs: number | null,
  as: number | null,
): BenchGame => ({
  gameId: id,
  season,
  week: 1,
  seasonType: "REG",
  home,
  away,
  kickoffMs,
  neutral: false,
  homeScore: hs,
  awayScore: as,
});
const P: EloStreamParams = { k: 20, home: 0, carry: 0.5, mov: false };

void describe("eloStream (Task 004 WS1)", () => {
  void it("hand-computed: A beats B at even ratings → +10 / −10 with K 20; the next forecast sees a 20-point gap", () => {
    const games = [g("1", 2023, "A", "B", T0, 24, 10), g("2", 2023, "A", "B", T0 + 7 * D, 20, 17)];
    const out = eloStream(games, H, P);
    assert.equal(out.get("1")?.diff, 0);
    assert.equal(out.get("2")?.diff, 20);
  });
  void it("a final is used only once kickoff + 3.5 h ≤ decision time (same-day slots)", () => {
    const games = [
      g("1", 2023, "A", "B", T0, 24, 10),
      g("2", 2023, "A", "C", T0 + 3.5 * H, 20, 17),
    ];
    assert.equal(eloStream(games, H, P).get("2")?.diff, 0); // T−1h = T0 + 2.5 h: game 1 still in play
    assert.equal(eloStream(games, 0, P).get("2")?.diff, 10); // at kickoff of game 2 game 1 is known
  });
  void it("between seasons ratings regress toward 1500 by `carry`", () => {
    const games = [
      g("1", 2023, "A", "B", T0, 24, 10),
      g("2", 2024, "A", "B", T0 + 365 * D, 20, 17),
    ];
    assert.equal(eloStream(games, H, P).get("2")?.diff, 10); // 1510/1490 → 1505/1495
  });
  void it("home points shape the update, not the reported difference; neutral sites get none", () => {
    const withHome: EloStreamParams = { ...P, home: 100 };
    const games = [g("1", 2023, "A", "B", T0, 24, 10), g("2", 2023, "A", "B", T0 + 7 * D, 20, 17)];
    const out = eloStream(games, H, withHome);
    // E(A) = 1/(1+10^(−100/400)) = 0.64; delta = 20·0.36 = 7.2 → diff 14.4
    assert.ok(Math.abs((out.get("2")?.diff ?? 0) - 14.4) < 0.05);
    assert.ok(Math.abs((out.get("2")?.pHome ?? 0) - 1 / (1 + 10 ** (-(14.4 + 100) / 400))) < 1e-3);
    const neutral = eloStream([{ ...games[0], neutral: true }, games[1]], H, withHome);
    assert.equal(neutral.get("2")?.diff, 20);
  });
  void it("a tie moves the favourite down; unplayed games forecast but never update", () => {
    const games = [
      g("1", 2023, "A", "B", T0, 17, 17),
      g("2", 2023, "A", "B", T0 + 7 * D, null, null),
      g("3", 2023, "A", "B", T0 + 14 * D, 1, 0),
    ];
    const out = eloStream(games, H, P);
    assert.equal(out.get("2")?.diff, 0);
    assert.equal(out.get("3")?.diff, 0);
  });
});
