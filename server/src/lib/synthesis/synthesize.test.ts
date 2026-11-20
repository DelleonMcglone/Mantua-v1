/**
 * Task 008 — `synthesize`: the full per-game output, the no-eligible case
 * (market consensus, said plainly), as_of filtering, a missing market, a
 * missing eligible forecast, the evidence flag and the 002 adapter.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SynthesisForecaster } from "./forecaster.ts";
import { synthesize, synthesizeFrom } from "./synthesize.ts";
import type { SynthesisVersion } from "./types.ts";

const gate = (eligible: string[]) => ({
  reportId: "vault-x",
  decision: "kickoff − 1 h",
  eligible,
  excluded: [
    { model: "qb", reason: '007 verdict at kickoff − 1 h: "market is more reliable" (vault-x)' },
  ],
});

const version = (
  eligible: string[],
  w: Record<string, number>,
  samples: number[][] = [],
): SynthesisVersion => ({
  id: "v1",
  decision: "kickoff − 1 h",
  method: eligible.length ? "shrunk stacking" : "market only",
  lambda: eligible.length ? "30" : null,
  weights: { a: 0, b: 1, w },
  samples: samples.map((s) => ({
    a: 0,
    b: 1,
    w: Object.fromEntries(eligible.map((m, i) => [m, s[i]])),
  })),
  gate: gate(eligible),
  training: { seasons: [2021, 2022], rows: 500, market: "closing line" },
  seed: 1,
  resamples: samples.length,
});

const T = 1_000_000;

describe("synthesizeFrom", () => {
  it("with no eligible model returns the market consensus and says so", () => {
    const o = synthesizeFrom(version([], {}), "g", T, { p: 0.6, asOf: T - 5 }, { qb: { p: 0.9 } });
    assert.equal(o.p, 0.6);
    assert.deepEqual(o.interval, [0.6, 0.6]);
    assert.equal(o.edge, 0);
    assert.equal(o.evidence, false);
    assert.deepEqual(o.contributions, []);
    assert.equal(o.excluded[0].model, "qb");
    assert.match(o.note, /No model passed the Task 007 gate.*market consensus/);
  });

  it("without a market returns no probability, never a model-only one", () => {
    const o = synthesizeFrom(version(["m"], { m: 0.5 }), "g", T, null, { m: { p: 0.9 } });
    assert.equal(o.p, null);
    assert.equal(o.interval, null);
    assert.equal(o.evidence, false);
    assert.match(o.note, /no market/);
  });

  it("refuses a market or forecast newer than as_of", () => {
    const late = synthesizeFrom(version([], {}), "g", T, { p: 0.6, asOf: T + 1 }, {});
    assert.equal(late.p, null);
    const o = synthesizeFrom(
      version(["m"], { m: 0.5 }),
      "g",
      T,
      { p: 0.6, asOf: T },
      { m: { p: 0.9, asOf: T + 1 } },
    );
    assert.equal(o.p, 0.6);
    assert.match(o.excluded.find((e) => e.model === "m")?.reason ?? "", /newer than as_of/);
  });

  it("drops a missing eligible forecast's term without renormalizing the others", () => {
    const o = synthesizeFrom(
      version(["m1", "m2"], { m1: 0.5, m2: 0.5 }),
      "g",
      T,
      { p: 0.5, asOf: T },
      { m1: { p: 0.6 } },
    );
    const m1 = o.contributions.find((c) => c.model === "m1");
    assert.equal(m1?.weight, 0.5);
    assert.match(o.excluded.find((e) => e.model === "m2")?.reason ?? "", /no forecast/);
    assert.ok(Math.abs((o.p ?? 0) - 1 / (1 + Math.exp(-0.5 * Math.log(0.6 / 0.4)))) < 1e-9);
  });

  it("reports contributions, interval, edge, disagreement and the evidence flag", () => {
    const v = version(["m1", "m2"], { m1: 0.4, m2: 0.3 }, [
      [0.35, 0.25],
      [0.45, 0.35],
      [0.4, 0.3],
    ]);
    const o = synthesizeFrom(v, "g", T, { p: 0.5, asOf: T }, { m1: { p: 0.7 }, m2: { p: 0.65 } });
    assert.equal(o.contributions.length, 2);
    assert.ok(o.interval && o.interval[0] > 0.5, JSON.stringify(o.interval));
    assert.equal(o.evidence, true);
    assert.ok((o.edge ?? 0) > 0);
    assert.equal(o.disagreement?.n, 2);
    assert.ok(Math.abs(o.disagreement.range - 0.05) < 1e-9);
  });

  it("the flag stays false when the interval includes the market", () => {
    const v = version(["m1"], { m1: 0.1 }, [[-0.2], [0.1], [0.4]]);
    const o = synthesizeFrom(v, "g", T, { p: 0.5, asOf: T }, { m1: { p: 0.7 } });
    assert.equal(o.evidence, false);
  });
});

describe("synthesize (async) and the 002 adapter", () => {
  const deps = {
    version: version([], {}),
    market: (_g: string, asOf: number) => Promise.resolve({ p: 0.55, asOf: asOf - 10 }),
    forecast: () => Promise.resolve(null),
  };

  it("reads only data at or before as_of", async () => {
    const o = await synthesize("g", T, deps);
    assert.equal(o.p, 0.55);
    assert.equal(o.marketAsOf, T - 10);
  });

  it("implements the Forecaster interface", async () => {
    const f = new SynthesisForecaster(deps);
    assert.equal(f.version, "v1");
    const p = await f.predict("g", T);
    assert.equal(p?.pHomeWin, 0.55);
    assert.ok(p.asOf <= T);
    const none = new SynthesisForecaster({ ...deps, market: () => Promise.resolve(null) });
    assert.equal(await none.predict("g", T), null);
  });
});
