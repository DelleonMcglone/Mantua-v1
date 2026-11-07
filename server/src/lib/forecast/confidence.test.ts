import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inverseLogit, logit } from "./calibration-blend.ts";
import { confidenceReport } from "./confidence.ts";
import { fitLogistic, temper, temperatureGrid } from "./confidence-fit.ts";
import { rec } from "./fixture.ts";

/**
 * Task 108 — a model whose log-odds are half the truth's, against a
 * reference that is the truth. Outcomes are laid out to match the true
 * frequencies exactly, so the measure is read on a known answer.
 */
const TRUE = [0.15, 0.25, 0.35, 0.65, 0.75, 0.85];
const PER = 20;
function build(compress: number) {
  const out = [];
  let i = 0;
  for (const p of TRUE) {
    const wins = Math.round(p * PER);
    for (let k = 0; k < PER; k += 1) {
      const model = inverseLogit(compress * logit(p));
      out.push(
        rec({
          id: `v${String(i)}`,
          providerEventId: `g${String(i)}`,
          agentBps: Math.round(model * 10_000),
          referenceBookBps: Math.round(p * 10_000),
          outcome: k < wins ? 1 : 0,
          eventStartsAt: new Date(Date.UTC(2026, 8, 1 + Math.floor(i / 10))),
          createdAt: new Date(Date.UTC(2026, 8, 1 + Math.floor(i / 10), 10)),
        }),
      );
      i += 1;
    }
  }
  return out;
}

void describe("confidence — a timid model against a calibrated reference (Task 108)", () => {
  const r = confidenceReport(build(0.5));

  void it("sits nearer 50% than the reference on every view, and its log-odds move half the market's", () => {
    assert.equal(r.n, 120);
    assert.equal(r.nWithReference, 120);
    assert.ok((r.extremity.diff ?? 0) < -0.05, "model − reference extremity is clearly negative");
    assert.equal(r.extremity.shareModelNearer50, 1);
    assert.ok(r.extremity.diffCi95 && r.extremity.diffCi95[1] < 0, "the interval excludes zero");
    assert.ok(Math.abs((r.marketSlope.slope ?? 0) - 0.5) < 0.02);
  });

  void it("the outcome slope reads about 2 for the model and about 1 for the reference", () => {
    assert.ok(r.outcomeSlope.model);
    assert.ok(Math.abs(r.outcomeSlope.model.slope - 2) < 0.25, String(r.outcomeSlope.model.slope));
    assert.ok(
      r.outcomeSlope.model.ci95 && r.outcomeSlope.model.ci95[0] > 1,
      "underconfident beyond noise",
    );
    assert.ok(r.outcomeSlope.reference);
    assert.ok(
      Math.abs(r.outcomeSlope.reference.slope - 1) < 0.25,
      String(r.outcomeSlope.reference.slope),
    );
  });

  void it("one stretch of τ = 2 beats as-is out of sample and is recommended", () => {
    assert.equal(r.temperature.nTest, 60);
    assert.equal(r.temperature.recommendedTau, 2);
    assert.ok(r.temperature.note.startsWith("τ = 2:"));
    assert.ok(r.reading.includes("nearer 50%"));
    assert.ok(r.reading.includes("underconfident"));
  });

  void it("a calibrated model gets slope ≈ 1, no temperature, and a 'no temperature beat' note", () => {
    const c = confidenceReport(build(1));
    assert.ok(Math.abs((c.outcomeSlope.model?.slope ?? 0) - 1) < 0.2);
    assert.equal(c.temperature.recommendedTau, 1);
    assert.ok(c.temperature.note.includes("no temperature beat"));
    assert.ok(Math.abs(c.extremity.diff ?? 1) < 1e-9);
  });

  void it("a thin sample refuses to recommend and says so; an empty one is a zero report", () => {
    const thin = confidenceReport(build(0.5).slice(0, 20));
    assert.equal(thin.temperature.recommendedTau, 1);
    assert.ok(thin.temperature.note.includes("fewer than 30"));
    const empty = confidenceReport([]);
    assert.equal(empty.n, 0);
    assert.equal(empty.outcomeSlope.model, null);
    assert.equal(empty.reading, "No settled pregame views to measure.");
  });
});

void describe("confidence-fit primitives", () => {
  void it("temper stretches away from 50% for τ > 1 and is identity at τ = 1", () => {
    assert.ok(temper(0.6, 2) > 0.6 && temper(0.4, 2) < 0.4);
    assert.ok(Math.abs(temper(0.37, 1) - 0.37) < 1e-12);
  });
  void it("fitLogistic needs both outcomes", () => {
    assert.equal(
      fitLogistic([
        { at: 1, p: 0.6, y: 1 },
        { at: 2, p: 0.7, y: 1 },
        { at: 3, p: 0.8, y: 1 },
      ]),
      null,
    );
  });
  void it("temperatureGrid splits chronologically", () => {
    const g = temperatureGrid([
      { at: 3, p: 0.6, y: 1 },
      { at: 1, p: 0.4, y: 0 },
      { at: 2, p: 0.7, y: 1 },
    ]);
    assert.equal(g.nTrain, 1);
    assert.equal(g.nTest, 2);
    assert.equal(g.splitAt, 2);
  });
});
