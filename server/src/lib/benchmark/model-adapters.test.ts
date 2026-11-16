import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EloForecaster,
  LegacyEstimatorForecaster,
  knownFinalsAt,
  GAME_DURATION_MS,
} from "./model-adapters.ts";
import type { BenchGame } from "./forecaster.ts";

const H = 3_600_000;
const D = 24 * H;
const S0 = Date.parse("2024-09-08T17:00:00Z");
const g = (
  id: string,
  season: number,
  week: number,
  home: string,
  away: string,
  kickoffMs: number,
  hs: number | null,
  as: number | null,
): BenchGame => ({
  gameId: id,
  season,
  week,
  seasonType: week > 18 ? "POST" : "REG",
  home,
  away,
  kickoffMs,
  neutral: false,
  homeScore: hs,
  awayScore: as,
});
// 2024: A beats B twice, B beats C; 2025: A vs C week 1, then C vs B same Sunday later slot.
const games: BenchGame[] = [
  g("24_1", 2024, 1, "A", "B", S0, 30, 10),
  g("24_2", 2024, 2, "B", "C", S0 + 7 * D, 24, 20),
  g("24_3", 2024, 3, "A", "B", S0 + 14 * D, 27, 3),
  g("25_1", 2025, 1, "A", "C", S0 + 365 * D, 21, 17),
  g("25_2", 2025, 1, "C", "B", S0 + 365 * D + 3.5 * H, 10, 13),
  g("25_3", 2025, 2, "B", "A", S0 + 372 * D, null, null),
];

void describe("knownFinalsAt", () => {
  void it("a final is known only once kickoff + game duration has passed", () => {
    assert.equal(GAME_DURATION_MS, 3.5 * H);
    const T = S0 + 365 * D + 3.5 * H - H; // 1 h before the second 2025 game
    assert.deepEqual(
      knownFinalsAt(games, T).map((x) => x.gameId),
      ["24_1", "24_2", "24_3"],
    ); // the 1 pm game (25_1) is still in play at T
    assert.ok(knownFinalsAt(games, S0 + 365 * D + 3.5 * H).some((x) => x.gameId === "25_1"));
  });
});

void describe("LegacyEstimatorForecaster (Task 002)", () => {
  const f = new LegacyEstimatorForecaster(games);
  void it("predicts from finals known at the decision time; the forecast is stamped with that time", async () => {
    const T = S0 + 365 * D - H;
    const p = await f.predict("25_1", T);
    assert.ok(p);
    assert.equal(p.asOf, T);
    assert.ok(p.pHomeWin > 0.5 && p.pHomeWin < 1); // A at home; no 2025 finals yet
    assert.equal(p.source, "legacy-estimator");
    assert.match(String(p.metadata["version"]), /^legacy@[0-9a-f]{16}$/);
  });
  void it("later information changes the view: the same game asked after its kickoff is still pre-game data only", async () => {
    const before = await f.predict("25_2", S0 + 365 * D + 3.5 * H - H);
    const after = await f.predict("25_2", S0 + 365 * D + 3.5 * H + 4 * H);
    assert.ok(before && after);
    assert.notEqual(before.pHomeWin, after.pHomeWin); // the 1 pm final (25_1) became known in between
  });
  void it("season-scoped facts: last season's finals do not enter this season's record (Task 003 correction)", async () => {
    // Week 1 of 2025 at T: no 2025 finals are known, so the record factor is absent and
    // only the venue remains — 2024's 2-0 for A must not be counted.
    const p = await f.predict("25_1", S0 + 365 * D - H);
    assert.ok(p);
    assert.equal(p.metadata["knownFinals"], 0);
    assert.ok(Math.abs(p.pHomeWin - 0.525) < 1e-9); // 5000 + 250 home-advantage bps
  });
  void it("unknown game → null", async () => {
    assert.equal(await f.predict("nope", S0), null);
  });
});

void describe("EloForecaster (walk-forward)", () => {
  void it("ratings carried from the training seasons, updated only with finals known at T", async () => {
    const f = new EloForecaster(games, [2024]);
    const p1 = await f.predict("25_1", S0 + 365 * D - H);
    assert.ok(p1);
    assert.ok(p1.pHomeWin > 0.5); // A dominated 2024
    const early = await f.predict("25_2", S0 + 365 * D + 3.5 * H - H);
    const late = await f.predict("25_2", S0 + 365 * D + 3.5 * H + 4 * H);
    assert.ok(early && late);
    assert.notEqual(early.pHomeWin, late.pHomeWin);
    assert.equal(f.source, "elo-walk-forward");
    assert.equal(f.trainSeasons.join(","), "2024");
  });
  void it("refuses a decision time inside a training season", async () => {
    const f = new EloForecaster(games, [2024]);
    await assert.rejects(f.predict("24_3", S0 + 14 * D - H), /training season/);
  });
});
