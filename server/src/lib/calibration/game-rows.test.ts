import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { baseRates, toGameForecasts } from "./game-rows.ts";
import type { FeatureRow } from "../adjust/features.ts";

void describe("game rows (Task 006)", () => {
  void it("base rate for a season uses only the seasons before it", () => {
    const b = baseRates(
      [
        { season: 2019, y: 1 },
        { season: 2019, y: 0 },
        { season: 2020, y: 1 },
        { season: 2020, y: 1 },
        { season: 2020, y: null },
      ],
      2019,
    );
    assert.equal(b.has(2019), false);
    assert.equal(b.get(2020), 0.5);
    assert.equal(b.get(2021), 0.75);
  });
  const seg = {
    qbChange: true,
    heavyInjury: false,
    shortRest: false,
    neutral: false,
    stage: "late (wk 13–18)",
  };
  const row = (gameId: string, season: number, y: 0 | 1 | null): FeatureRow => ({
    gameId,
    season,
    homeTeam: "A",
    kickoffMs: 1,
    y,
    x: {},
    seg,
  });
  void it("keeps scored games in the asked seasons, with market, base rate and segment labels", () => {
    const out = toGameForecasts(
      new Map([
        ["a", 0.72],
        ["b", 0.4],
        ["c", 0.6],
      ]),
      [row("a", 2024, 1), row("b", 2023, 0), row("c", 2024, null), row("d", 2024, 1)],
      [2024],
      new Map([["a", 0.7]]),
      new Map([[2024, 0.56]]),
    );
    assert.equal(out.length, 1);
    assert.equal(out[0].pMarket, 0.7);
    assert.equal(out[0].pBase, 0.56);
    assert.equal(out[0].segments["favourite band (forecast)"], "70–80");
    assert.equal(out[0].segments["QB change"], "QB change");
    assert.equal(out[0].segments["favourite band (market)"], "70–80");
    assert.equal(out[0].segments["favourite side (forecast)"], "home favourite");
    assert.equal(out[0].segments["season type"], "regular season");
  });
});
