import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { columnsOf, fitSpec, predictRow, VERSIONS } from "./adj-models.ts";
import { assertNoTestInTrain, walkForwardFolds } from "./walk-forward.ts";
import { precomputedForecaster } from "./adj-forecaster.ts";
import type { FeatureRow } from "./features.ts";

const row = (i: number, season: number): FeatureRow => {
  const eloLogit = ((i % 21) - 10) / 10;
  const p = 1 / (1 + Math.exp(-(0.2 + 1.2 * eloLogit)));
  return {
    gameId: `${String(season)}_${String(i)}`,
    season,
    homeTeam: "KC",
    kickoffMs: i,
    y: (i * 7919) % 100 < p * 100 ? 1 : 0,
    x: {
      const: 1,
      home: 1,
      homePost2020: season >= 2020 ? 1 : 0,
      homeTrend: (season - 2020) / 5,
      fixLogit: (((i * 13) % 17) - 8) / 10,
      eloLogit,
      qbAdj: 0,
    },
    seg: {
      qbChange: false,
      heavyInjury: false,
      shortRest: false,
      neutral: false,
      stage: "early (wk 1–6)",
    },
  };
};
const rows = [2016, 2017, 2018, 2019, 2020].flatMap((s) =>
  Array.from({ length: 300 }, (_, i) => row(i, s)),
);

void describe("versions and columns (Task 004)", () => {
  void it("v_a1 → v_a4 add one workstream at a time; v_a1 keeps a constant home edge, v_a2+ zero it at neutral sites", () => {
    assert.deepEqual(
      VERSIONS.map((v) => v.name),
      ["v_a1", "v_a2", "v_a3", "v_a4"],
    );
    assert.deepEqual(columnsOf(VERSIONS[0], "const"), ["const", "fixLogit", "eloLogit"]);
    assert.deepEqual(columnsOf(VERSIONS[1], "era").slice(0, 3), [
      "home",
      "homePost2020",
      "neutralHome",
    ]);
    assert.ok(columnsOf(VERSIONS[2], "fixed").includes("qbAdj"));
    assert.ok(columnsOf(VERSIONS[3], "fixed").includes("olCluster"));
  });
  void it("fits on training seasons and predicts in (0, 1)", () => {
    const f = fitSpec(rows, [2016, 2017, 2018, 2019], VERSIONS[0]);
    assert.ok(f);
    const p = predictRow(f, row(20, 2020));
    assert.ok(p > 0.5 && p < 1);
  });
});

void describe("walk-forward folds", () => {
  void it("train on every season before the test season; a fold that would train on its test season is refused", () => {
    assert.deepEqual(walkForwardFolds([2021, 2022], 2016), [
      { test: 2021, train: [2016, 2017, 2018, 2019, 2020] },
      { test: 2022, train: [2016, 2017, 2018, 2019, 2020, 2021] },
    ]);
    assert.throws(() => {
      assertNoTestInTrain({ test: 2021, train: [2020, 2021] });
    }, /include or follow/);
    assert.throws(() => {
      assertNoTestInTrain({ test: 2021, train: [2022] });
    }, /include or follow/);
  });
});

void describe("precomputedForecaster", () => {
  const games = [
    {
      gameId: "g",
      season: 2025,
      week: 1,
      seasonType: "REG" as const,
      home: "A",
      away: "B",
      kickoffMs: 10_000_000,
      neutral: false,
      homeScore: 1,
      awayScore: 0,
    },
  ];
  const f = precomputedForecaster("v", "1", games, new Map([["g", 0.6]]), 3_600_000);
  void it("answers at its decision time only", async () => {
    assert.equal((await f.predict("g", 10_000_000 - 3_600_000))?.pHomeWin, 0.6);
    await assert.rejects(
      f.predict("g", 10_000_000 - 24 * 3_600_000),
      /forecast at kickoff − 60 min only/,
    );
    assert.equal(await f.predict("nope", 0), null);
  });
});
