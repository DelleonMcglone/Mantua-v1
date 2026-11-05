import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ScoredRecord } from "../forecast/scoring.ts";
import { venueBenchmark, type BookCheckpointRow, type VenueLedgerRow } from "./venue-benchmark.ts";

const T0 = Date.parse("2026-11-06T01:15:00Z");
const base: ScoredRecord = {
  id: "r",
  sessionId: null,
  marketId: null,
  providerEventId: "401",
  league: "nfl",
  eventStartsAt: new Date(T0),
  createdAt: new Date(T0 - 3 * 3_600_000),
  outcomeIndex: 0,
  agentBps: 6000,
  referenceBookBps: 6500,
  referencePoolBps: null,
  closingBps: null,
  closingCapturedAfterKickoff: false,
  liquidityUsdc: null,
  confidence: null,
  source: "agent",
  action: "no_trade",
  modelVersion: "legacy-1",
  afterKickoff: false,
  checkpoint: null,
  outcome: 1,
  voided: false,
};
const rec = (over: Partial<ScoredRecord>): ScoredRecord => ({ ...base, ...over });
const shadow = (id: string, checkpoint: "t24" | "t1", bps: number, outcome: 0 | 1 = 1) =>
  rec({
    id: `s-${id}-${checkpoint}`,
    providerEventId: id,
    source: "shadow_elo",
    modelVersion: "elo-1",
    checkpoint,
    agentBps: bps,
    outcome,
  });

const venue = (
  id: string,
  label: "t24" | "t1",
  bps: number,
  quarantined = false,
): VenueLedgerRow => ({
  providerEventId: id,
  label,
  homePriceBps: bps,
  quarantined,
});
const book = (id: string, label: "t24" | "t1", bps: number): BookCheckpointRow => ({
  providerEventId: id,
  label,
  homeImpliedBps: bps,
});

void describe("venueBenchmark (Task 101)", () => {
  void it("pairs each subject with the venue at the same checkpoint and reports comparison statistics only", () => {
    // Game 401: home won. Legacy 60%, shadow t1 70%, book t1 65%, venue t1 68%.
    // Game 402: away side row (outcomeIndex 1, agent 30% on away = 70% home), home lost; venue t1 55%.
    const records = [
      rec({}),
      shadow("401", "t1", 7000),
      rec({
        id: "r2",
        providerEventId: "402",
        outcomeIndex: 1,
        agentBps: 3000,
        referenceBookBps: null,
        outcome: 1,
      }),
    ];
    const report = venueBenchmark(
      records,
      [venue("401", "t1", 6800), venue("402", "t1", 5500), venue("403", "t24", 5000)],
      [book("401", "t1", 6500)],
      new Date(T0 + 86_400_000),
    );
    assert.equal(report.venue, "polymarket");
    assert.deepEqual(report.coverage, {
      rows: 3,
      games: 3,
      quarantinedRows: 0,
      byLabel: { t1: 2, t24: 1 },
    });
    const t1 = report.checkpoints.find((c) => c.checkpoint === "t1");
    assert.ok(t1);
    assert.equal(t1.venueGames, 2);
    assert.equal(t1.settled, 2);
    const legacy = t1.comparisons.find((c) => c.subject === "legacy");
    assert.ok(legacy);
    assert.equal(legacy.n, 2);
    // Per-game (subject − venue) Brier: 401 (0.4²−0.32²)=0.0576; 402 home lost: (0.7²−0.55²)=0.1875.
    assert.ok(Math.abs((legacy.brierDiffVsVenue ?? 0) - (0.0576 + 0.1875) / 2) < 1e-9);
    assert.equal(legacy.meanAbsGapBps, 1150);
    assert.equal(legacy.sameFavourite, 1);
    const sh = t1.comparisons.find((c) => c.subject === "shadow_elo");
    assert.ok(sh);
    assert.equal(sh.n, 1);
    assert.ok(Math.abs((sh.brierDiffVsVenue ?? 0) - (0.09 - 0.1024)) < 1e-9);
    const bk = t1.comparisons.find((c) => c.subject === "sportsbook");
    assert.ok(bk);
    assert.equal(bk.n, 1);
    assert.ok(Math.abs((bk.subjectBrier ?? 0) - 0.1225) < 1e-9);
    // t24 has a venue row but no settled game.
    const t24 = report.checkpoints.find((c) => c.checkpoint === "t24");
    assert.ok(t24);
    assert.equal(t24.venueGames, 1);
    assert.equal(t24.settled, 0);
    assert.equal(
      t24.comparisons.every((c) => c.n === 0),
      true,
    );
  });

  void it("quarantined rows are counted and excluded; nothing in the output is a venue price", () => {
    const report = venueBenchmark(
      [rec({})],
      [venue("401", "t1", 6800, true)],
      [],
      new Date(T0 + 86_400_000),
    );
    assert.equal(report.coverage.quarantinedRows, 1);
    assert.equal(report.checkpoints.find((c) => c.checkpoint === "t1")?.venueGames, 0);
    const json = JSON.stringify(report);
    assert.equal(/homePriceBps|awayPriceBps|6800/.test(json), false);
    assert.match(report.disclosure, /comparison statistics/i);
  });

  void it("the shadow subject uses the row at the same checkpoint, not the latest one", () => {
    const report = venueBenchmark(
      [rec({}), shadow("401", "t24", 5500), shadow("401", "t1", 7000)],
      [venue("401", "t24", 6000)],
      [],
      new Date(T0 + 86_400_000),
    );
    const sh = report.checkpoints
      .find((c) => c.checkpoint === "t24")
      ?.comparisons.find((c) => c.subject === "shadow_elo");
    // (0.45² − 0.4²) = 0.0425
    assert.ok(Math.abs((sh?.brierDiffVsVenue ?? 0) - 0.0425) < 1e-9);
  });
});
