import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSilent, runSpecialists, SPECIALISTS } from "./specialists.ts";
import type { FeatureRow } from "../adjust/features.ts";
import type { EloRun } from "../adjust/elo-tune.ts";

const seg = {
  qbChange: false,
  heavyInjury: false,
  shortRest: false,
  neutral: false,
  stage: "early (wk 1–6)",
};
const rows: FeatureRow[] = [];
const points = new Map<string, { diff: number; pHome: number }>();
for (const season of [2016, 2017, 2018, 2019, 2020])
  for (let i = 0; i < 300; i += 1) {
    const gameId = `${String(season)}-${String(i)}`;
    const diff = ((i % 21) - 10) * 20;
    const qbAdj = i % 5 === 0 ? (i % 2 ? -6 : 6) : 0;
    const z = 0.3 + (diff * Math.LN10) / 400 + 0.08 * qbAdj;
    const y = (i * 7919 + season) % 100 < (1 / (1 + Math.exp(-z))) * 100 ? 1 : 0;
    points.set(gameId, { diff, pHome: 0.5 });
    rows.push({
      gameId,
      season,
      homeTeam: "A",
      kickoffMs: 0,
      y,
      seg,
      x: {
        const: 1,
        eloLogit: 0,
        qbAdj,
        injOL: 0,
        restDiff: 0,
        neutralHome: 0,
        international: 0,
        homePost2020: season >= 2020 ? 1 : 0,
      },
    });
  }
const runs: EloRun[] = [
  {
    params: { k: 20, home: 30, carry: 0.5, mov: true },
    points,
    bySeason: new Map([[2016, [1, 10]]]),
  },
];

void describe("specialists (Task 005)", () => {
  const out = runSpecialists(rows, runs, [2019, 2020], 2016);
  void it("every specialist forecasts every test game, with probabilities in (0, 1)", () => {
    for (const name of ["elo", ...Object.keys(SPECIALISTS)]) {
      const m = out.outputs.get(name);
      assert.ok(m, name);
      assert.equal(m.size, 600, name);
      for (const o of m.values()) assert.ok(o.p > 0 && o.p < 1);
    }
  });
  void it("log-odds math: p = σ(logit(baseline) + adjustment)", () => {
    const o = out.outputs.get("qb")?.get("2020-10");
    assert.ok(o);
    const logit = (p: number) => Math.log(p / (1 - p));
    assert.ok(Math.abs(logit(o.p) - (logit(o.baselineP) + o.adjustment)) < 1e-9);
    assert.ok(o.adjustment > 0); // qbAdj +6 and a positive coefficient
  });
  void it("nothing to say: no QB change → silent with an adjustment of exactly 0", () => {
    const o = out.outputs.get("qb")?.get("2020-1");
    assert.ok(o);
    assert.equal(o.silent, true);
    assert.equal(o.adjustment, 0);
    assert.equal(o.p, o.baselineP);
    assert.equal(isSilent("injury", { injOL: 0 }), true);
    assert.equal(isSilent("injury", { injOL: 0.3 }), false);
  });
  void it("the Elo specialist is the baseline: adjustment 0, never silent", () => {
    const o = out.outputs.get("elo")?.get("2019-7");
    assert.ok(o);
    assert.equal(o.adjustment, 0);
    assert.equal(o.silent, false);
  });
});
