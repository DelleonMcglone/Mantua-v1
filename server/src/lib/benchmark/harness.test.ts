import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { collectForecasts, LookAheadError } from "./harness.ts";
import type { BenchGame, Forecast, Forecaster } from "./forecaster.ts";
import { declareSplit } from "./oos.ts";

const H = 3_600_000;
const K = Date.parse("2025-09-07T17:00:00Z");
const g = (
  id: string,
  season: number,
  hs: number | null,
  as: number | null,
  kickoffMs = K,
): BenchGame => ({
  gameId: id,
  season,
  week: 1,
  seasonType: "REG",
  home: "A",
  away: "B",
  kickoffMs,
  neutral: false,
  homeScore: hs,
  awayScore: as,
});
const games = [
  g("w", 2025, 20, 10),
  g("l", 2025, 3, 30),
  g("tie", 2025, 7, 7),
  g("open", 2025, null, null),
  g("w", 2025, 20, 10),
  g("train", 2024, 1, 0),
];

function fake(
  source: string,
  table: Partial<Record<string, (asOf: number) => Forecast | null>>,
  closingLine = false,
): Forecaster {
  return {
    source,
    version: "t",
    closingLine,
    predict: (id, asOf) => Promise.resolve(table[id]?.(asOf) ?? null),
  };
}
const honest =
  (p: number) =>
  (asOf: number): Forecast => ({ pHomeWin: p, asOf, source: "m", metadata: {} });
const model = fake("model", {
  w: honest(0.7),
  l: honest(0.6),
  tie: honest(0.5),
  open: honest(0.5),
  train: honest(0.9),
});
const market = fake("market", {
  w: honest(0.65),
  l: honest(0.55),
  tie: honest(0.5),
  open: honest(0.5),
  train: honest(0.9),
});
const split = declareSplit([2024], [2025]);

void describe("collectForecasts (Task 002 harness)", () => {
  void it("scores the intersection at the matched decision time; ties, open games, duplicates and training seasons are counted, not scored", async () => {
    const r = await collectForecasts(games, model, market, {
      decision: { kind: "offset", hoursBefore: 1 },
      split,
    });
    assert.deepEqual(
      r.games.map((x) => x.gameId),
      ["w", "l"],
    );
    assert.equal(r.games[0]?.decisionMs, K - H);
    assert.equal(r.games[0]?.pModel, 0.7);
    assert.equal(r.games[0]?.pMarket, 0.65);
    assert.equal(r.games[0]?.y, 1);
    assert.equal(r.games[1]?.y, 0);
    assert.deepEqual(r.dropped, {
      ties: 1,
      noOutcome: 1,
      missingModel: 0,
      missingMarket: 0,
      duplicates: 1,
      trainingSeason: 1,
    });
  });
  void it("a game one forecaster cannot price leaves the intersection and is counted", async () => {
    const thin = fake("market", { w: honest(0.65) });
    const r = await collectForecasts(games, model, thin, {
      decision: { kind: "offset", hoursBefore: 1 },
      split,
    });
    assert.deepEqual(
      r.games.map((x) => x.gameId),
      ["w"],
    );
    assert.equal(r.dropped.missingMarket, 1);
  });
  void it("no look-ahead: a forecast stamped after the decision time is an error, not a row", async () => {
    const leaky = fake("model", {
      w: () => ({ pHomeWin: 0.9, asOf: K - H + 1, source: "m", metadata: {} }),
    });
    await assert.rejects(
      collectForecasts(games, leaky, market, {
        decision: { kind: "offset", hoursBefore: 1 },
        split,
      }),
      LookAheadError,
    );
  });
  void it("a closing-line forecaster is admitted only when a closing comparison is requested", async () => {
    const closing = fake(
      "market",
      { w: () => ({ pHomeWin: 0.66, asOf: K - 5 * 60_000, source: "c", metadata: {} }) },
      true,
    );
    await assert.rejects(
      collectForecasts(games, model, closing, {
        decision: { kind: "offset", hoursBefore: 1 },
        split,
      }),
      /closing/,
    );
    const r = await collectForecasts(games, model, closing, {
      decision: { kind: "closing" },
      split,
    });
    assert.equal(r.games[0]?.decisionMs, K);
    assert.equal(r.games[0]?.pMarket, 0.66);
  });
});
