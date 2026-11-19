import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom } from "../calibration/random.ts";
import type { GameForecast } from "../calibration/scorecard.ts";
import { evaluateCandidate, marketRows } from "./evaluate.ts";
import { adjustFamily } from "./family.ts";
import { segmentMap } from "./segment-map.ts";

const sig = (z: number) => 1 / (1 + Math.exp(-z));
function games(n: number, w: number, seed: number, season: number): GameForecast[] {
  const rnd = seededRandom(seed);
  return Array.from({ length: n }, (_, i) => {
    const m = (rnd() - 0.5) * 3;
    const s = (rnd() - 0.5) * 3;
    const y: 0 | 1 = rnd() < sig(m + w * s) ? 1 : 0;
    return {
      gameId: `${String(season)}-${String(i)}`,
      season,
      kickoffMs: i,
      p: sig(m + s),
      y,
      pMarket: i % 10 === 9 ? null : sig(m),
      pBase: 0.57,
      segments: {
        "season type": i % 25 === 0 ? "playoffs" : "regular season",
        "QB change": i % 50 === 1 ? "QB change" : "no QB change",
        "favourite band (market)": "50–60",
      },
    };
  });
}
const opts = { seed: 3, resamples: 200 };
const run = (w: number, name: string) =>
  evaluateCandidate({
    model: name,
    kind: "test",
    mode: "kickoff − 1 h",
    rows: games(1000, w, 11, 2026),
    scoredGames: 1020,
    dev: marketRows(games(3000, w, 12, 2024)),
    meta: { setup: "test", seasons: [2026], market: "synthetic", version: "1" },
    opts,
  });

void describe("evaluation pipeline (Task 007)", () => {
  const good = run(0.7, "informative");
  const none = run(0, "noise");
  void it("coverage counts scored, forecast and market-paired games", () => {
    assert.deepEqual(good.coverage, { games: 1020, forecast: 1000, withMarket: 900 });
  });
  void it("the tests run on regular-season games with a market; playoffs are separate", () => {
    assert.equal(good.encompassing?.n, 860); // 960 regular, of which 100 lack a market
    assert.equal(good.playoffs.n, 40); // every 25th game, all with a market
    assert.equal(good.scorecard.n, 960);
  });
  void it("one BH family over three tests per line; verdicts follow the rules", () => {
    const adj = adjustFamily([good, none], 200);
    assert.equal(adj.length, 2);
    assert.equal(adj[0].verdict, "adds information beyond market");
    assert.equal(adj[1].verdict, "market is more reliable");
    assert.ok(adj[0].q.gain >= adj[0].raw.gain);
    assert.equal(adjustFamily([good], 2000)[0].verdict, "insufficient data");
  });
  void it("segment map: small segments listed but not tested; tested cells get adjusted values", () => {
    const cells = segmentMap(
      [
        {
          model: "informative",
          mode: "kickoff − 1 h",
          rows: games(1000, 0.7, 11, 2026),
          combination: good.combination,
        },
      ],
      opts,
    );
    const qb = cells.find((c) => c.segment === "QB change" && c.value === "QB change");
    assert.equal(qb?.reading, "too few games");
    const band = cells.find((c) => c.segment === "favourite band (market)");
    assert.ok(band?.gain && band.gain.q >= band.gain.p);
    assert.equal(band.reading, "model adds");
  });
});
