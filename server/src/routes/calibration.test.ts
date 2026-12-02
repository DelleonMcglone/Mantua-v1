import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rec } from "../lib/forecast/fixture.ts";
import { buildCalibrationReport } from "./calibration.ts";

void describe("buildCalibrationReport", () => {
  void it("totals count records, unique views, scoreable, pending, voided and after-kickoff", () => {
    const r = buildCalibrationReport(
      [
        rec({ id: "a" }),
        rec({ id: "b", outcome: null }),
        rec({ id: "c", outcome: null, voided: true }),
        rec({ id: "d", afterKickoff: true }),
        rec({ id: "e", action: "proposed" }),
        rec({ id: "e-fill", providerEventId: "e", action: "filled" }),
        rec({ id: "f", closingCapturedAfterKickoff: true }),
      ],
      123,
    );
    assert.equal(r.generatedAt, 123);
    assert.deepEqual(r.totals, {
      records: 7,
      views: 6,
      scoreable: 4,
      pending: 1,
      voided: 1,
      afterKickoff: 1,
      closingCapturedAfterKickoff: 1,
      shadowRows: 0,
      checkpointRows: 0,
    });
    assert.equal(r.all.n, 3, "a, e and f — b, c are unsettled and d is after kickoff");
    assert.equal(r.tradesOnly.n, 1);
    assert.equal(r.hitl.proposals, 1);
    assert.equal(r.hitl.approved, 1);
    assert.equal(r.readiness.rules.length, 4);
    assert.equal(r.readiness.passing, false);
  });
});

void describe("buildCalibrationReport — shadow rows stay out of the legacy sections (Task 090)", () => {
  void it("a shadow row is counted, scored under shadow, and absent from all, homeGap and clv", () => {
    const kick = new Date("2026-11-01T18:00:00Z");
    const legacy = rec({
      id: "legacy",
      providerEventId: "g",
      agentBps: 5500,
      referenceBookBps: 6000,
      closingBps: 6100,
      outcome: 1,
      eventStartsAt: kick,
      createdAt: new Date("2026-11-01T10:00:00Z"),
    });
    const shadow = rec({
      id: "shadow",
      providerEventId: "g",
      source: "shadow_elo",
      modelVersion: "elo-shadow-test",
      checkpoint: "t1",
      agentBps: 7000,
      referenceBookBps: 6000,
      closingBps: 6100,
      outcome: 1,
      eventStartsAt: kick,
      createdAt: new Date("2026-11-01T17:30:00Z"),
    });
    const r = buildCalibrationReport([legacy, shadow], 0);
    assert.equal(r.totals.records, 1);
    assert.equal(r.totals.shadowRows, 1);
    assert.equal(r.all.n, 1);
    assert.ok(
      Math.abs((r.all.agent.brier ?? 0) - 0.2025) < 1e-9,
      "the legacy view, not the later shadow row",
    );
    assert.equal(r.homeGap.games, 1);
    assert.ok(Math.abs((r.homeGap.agentBrier ?? 0) - 0.2025) < 1e-9);
    assert.equal(r.clv.all.n, 1);
    assert.equal(r.shadow.length, 1);
    assert.equal(r.shadow[0]?.paired, 1);
    assert.ok(Math.abs((r.shadow[0]?.legacy.brier ?? 0) - 0.2025) < 1e-9);
  });
});

void describe("buildCalibrationReport — checkpoint rows stay out of the legacy sections (Task 103)", () => {
  void it("a checkpoint row is counted, used for pairing, and absent from all, homeGap and readiness", () => {
    const kick = new Date("2026-11-01T18:00:00Z");
    const page = rec({
      id: "page",
      providerEventId: "g",
      source: "page",
      agentBps: 5500,
      referenceBookBps: 6000,
      closingBps: 6100,
      outcome: 1,
      eventStartsAt: kick,
      createdAt: new Date("2026-10-29T10:00:00Z"),
    });
    const checkpoint = rec({
      id: "cp",
      providerEventId: "g",
      source: "checkpoint",
      checkpoint: "t1",
      agentBps: 5000,
      referenceBookBps: 6000,
      closingBps: 6100,
      outcome: 1,
      eventStartsAt: kick,
      createdAt: new Date("2026-11-01T17:05:03Z"),
    });
    const shadow = rec({
      id: "shadow",
      providerEventId: "g",
      source: "shadow_elo",
      modelVersion: "elo-x",
      checkpoint: "t1",
      agentBps: 6500,
      referenceBookBps: 6000,
      closingBps: 6100,
      outcome: 1,
      eventStartsAt: kick,
      createdAt: new Date("2026-11-01T17:05:00Z"),
    });
    const r = buildCalibrationReport([page, checkpoint, shadow], 0);
    assert.equal(r.totals.records, 1, "the page view only");
    assert.equal(r.totals.shadowRows, 1);
    assert.equal(r.totals.checkpointRows, 1);
    assert.equal(r.all.n, 1);
    assert.ok(
      Math.abs((r.all.agent.brier ?? 0) - 0.2025) < 1e-9,
      "the page view's Brier, not the checkpoint row's",
    );
    assert.equal(r.homeGap.games, 1);
    assert.equal(r.shadow[0]?.paired, 1);
    assert.ok(
      Math.abs((r.shadow[0]?.legacy.brier ?? 0) - 0.25) < 1e-9,
      "the shadow pair uses the checkpoint row (0.5000 vs won)",
    );
    assert.equal(r.shadow[0]?.pairedAligned, 1, "same tick: inside the t1 window");
  });
});

void describe("buildCalibrationReport — coverage rides along only when the games are read (Task 104)", () => {
  void it("is absent without games and present, counting the ledger, with them", () => {
    const kick = new Date("2026-11-01T18:00:00Z");
    const view = rec({ id: "v", providerEventId: "g1", eventStartsAt: kick });
    assert.equal(buildCalibrationReport([view], 0).coverage, undefined);
    const r = buildCalibrationReport([view], 0, [
      { providerEventId: "g1", startsAt: kick },
      { providerEventId: "g2", startsAt: kick },
    ]);
    assert.ok(r.coverage);
    assert.equal(r.coverage.resolvedGames, 2);
    assert.equal(r.coverage.legacyPregameView, 1);
    assert.equal(r.coverage.noForecastAtAll, 1);
  });
});

void describe("buildCalibrationReport — confidence rides on legacy rows only (Task 108)", () => {
  void it("reports the measure and ignores evaluation rows", () => {
    const kick = new Date("2026-11-01T18:00:00Z");
    const rows = [
      rec({ id: "a", agentBps: 5500, referenceBookBps: 6500, outcome: 1, eventStartsAt: kick }),
      rec({ id: "b", agentBps: 4500, referenceBookBps: 3500, outcome: 0, eventStartsAt: kick }),
      rec({ id: "c", agentBps: 5200, referenceBookBps: 6000, outcome: 1, eventStartsAt: kick }),
      rec({
        id: "s",
        source: "shadow_elo",
        checkpoint: "t1",
        agentBps: 9000,
        referenceBookBps: 6000,
        outcome: 1,
        eventStartsAt: kick,
      }),
    ];
    const r = buildCalibrationReport(rows, 0);
    assert.equal(r.confidence.n, 3, "the shadow row is not a legacy view");
    assert.equal(r.confidence.extremity.shareModelNearer50, 1);
    assert.equal(r.confidence.temperature.recommendedTau, 1, "too thin to recommend");
  });
});
