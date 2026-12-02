import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { binRows, forecastRows, provenanceRows } from "./forecast-record-rows.ts";
import type { PublicForecastRecord } from "./reputation-types.ts";

/** Task 107 / roadmap P2.3 — every figure of the forecast record comes from a pure, pinned mapping. */
const record: PublicForecastRecord = {
  version: "2026-11-06.1",
  sample: {
    records: 5,
    views: 5,
    scoreable: 3,
    pending: 1,
    afterKickoff: 1,
    voided: 0,
    firstAt: "2026-10-24T17:00:00.000Z",
    latestAt: "2026-11-01T10:00:00.000Z",
  },
  quality: {
    n: 3,
    brier: 0.183133,
    logLoss: 0.56,
    calibrationErrorBps: 2320,
    bins: [
      { fromBps: 4000, count: 1, meanPredictedBps: 4500, hitRateBps: 0 },
      { fromBps: 5000, count: 1, meanPredictedBps: 5500, hitRateBps: 10_000 },
      { fromBps: 6000, count: 1, meanPredictedBps: 6200, hitRateBps: 10_000 },
    ],
  },
  reference: {
    n: 2,
    brier: 0.14125,
    logLoss: 0.45,
    pairedBrierDiff: 0.0322,
    minDetectableDiff: 0.1289,
  },
  outcomes: { won: 2, lost: 1, pending: 1, voided: 0 },
  provenance: {
    modelVersions: [
      { modelVersion: "v1", views: 4 },
      { modelVersion: "v2", views: 1 },
    ],
    sources: [
      { source: "analyst", views: 1 },
      { source: "page", views: 2 },
    ],
    actions: [{ action: "no_trade", rows: 5 }],
  },
  limitations: ["3 settled views is fewer than 120: …"],
};

void describe("forecast record rows (Task 107)", () => {
  void it("headline rows carry the sample, the record with losses, and the reference gap as flat inside the noise floor", () => {
    const rows = forecastRows(record);
    const by = new Map(rows.map((r) => [r.label, r]));
    assert.equal(by.get("Settled views")?.value, "3");
    assert.equal(by.get("Record")?.value, "2–1");
    assert.equal(by.get("Brier (agent)")?.value, "0.1831");
    assert.equal(by.get("Calibration error")?.value, "23.2 pts");
    assert.equal(by.get("Brier vs sportsbook (n = 2)")?.value, "+0.0322 (agent − reference)");
    assert.equal(
      by.get("Brier vs sportsbook (n = 2)")?.tone,
      "flat",
      "0.0322 is inside a 0.1289 floor",
    );
    assert.equal(by.get("Smallest gap an interval could clear")?.value, "0.1289");
  });

  void it("a gap beyond the floor gets a direction: negative favours the agent", () => {
    const strong = {
      ...record,
      reference: { ...record.reference, pairedBrierDiff: -0.2, minDetectableDiff: 0.1289 },
    };
    const row = forecastRows(strong).find((r) => r.label.startsWith("Brier vs sportsbook"));
    assert.equal(row?.tone, "up");
    const worse = { ...record, reference: { ...record.reference, pairedBrierDiff: 0.2 } };
    assert.equal(forecastRows(worse).find((r) => r.label.startsWith("Brier vs"))?.tone, "down");
  });

  void it("bins render as bands with predicted, observed and the signed gap", () => {
    assert.deepEqual(binRows(record)[0], {
      band: "40–50%",
      n: 1,
      predicted: "45.0%",
      observed: "0.0%",
      gap: "+45.0 pts",
    });
  });

  void it("provenance lists versions, sources and actions with counts and the ledger span", () => {
    const by = new Map(provenanceRows(record).map((r) => [r.label, r.value]));
    assert.equal(by.get("Model versions"), "v1 (4), v2 (1)");
    assert.equal(by.get("Sources"), "analyst (1), page (2)");
    assert.equal(by.get("Actions"), "no_trade (5)");
    assert.equal(by.get("Ledger span"), "2026-10-24 to 2026-11-01");
  });

  void it("an empty record renders dashes, never NaN", () => {
    const empty: PublicForecastRecord = {
      ...record,
      sample: {
        ...record.sample,
        records: 0,
        views: 0,
        scoreable: 0,
        pending: 0,
        firstAt: null,
        latestAt: null,
      },
      quality: { n: 0, brier: null, logLoss: null, calibrationErrorBps: null, bins: [] },
      reference: {
        n: 0,
        brier: null,
        logLoss: null,
        pairedBrierDiff: null,
        minDetectableDiff: null,
      },
      outcomes: { won: 0, lost: 0, pending: 0, voided: 0 },
      provenance: { modelVersions: [], sources: [], actions: [] },
    };
    const text = JSON.stringify([forecastRows(empty), binRows(empty), provenanceRows(empty)]);
    assert.ok(!text.includes("NaN"));
    assert.ok(text.includes("— (n < 2)"));
  });
});
