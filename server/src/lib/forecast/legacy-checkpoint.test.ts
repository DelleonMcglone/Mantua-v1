import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { NewForecastRow } from "../../db/schema/forecasts.ts";
import {
  checkpointTargets,
  legacyCheckpointRow,
  recordLegacyCheckpoints,
} from "./legacy-checkpoint.ts";
import { CHECKPOINT_SOURCE } from "./team-strength/shadow-report.ts";

const now = new Date("2026-11-05T02:00:10Z");

/** A shadow row as the planner writes it, reduced to what the targets need. */
function shadowRow(id: string, checkpoint: "t24" | "t1", hours: number): NewForecastRow {
  return {
    providerEventId: id,
    eventStartsAt: new Date(now.getTime() + hours * 3_600_000),
    outcomeIndex: 0,
    outcomeLabel: "Home win",
    agentProbabilityBps: 5500,
    source: "shadow_elo",
    action: "no_trade",
    modelVersion: "elo-test",
    inputsSnapshot: { checkpoint, hoursToKickoff: hours },
  };
}

/** A successful analyze-tool output, the shape `forecastFromAnalysis` reads. */
function okAnalysis(id: string, bps: number): Record<string, unknown> {
  return {
    status: "ok",
    game: { providerEventId: id, league: "nfl", startsAt: "2026-11-06T01:15:00Z" },
    side: "home",
    team: "Ravens",
    analysis: { probabilityBps: bps, confidence: "medium", method: "test" },
    market: null,
    bookLine: { impliedProbabilityBps: 6000, source: "espn" },
    inputs: { note: "fixture" },
  };
}

void describe("legacy checkpoint — targets from this tick's shadow rows (Task 103)", () => {
  void it("one target per shadow row, carrying its checkpoint and hours to kickoff", () => {
    const targets = checkpointTargets([shadowRow("g1", "t24", 23.2), shadowRow("g2", "t1", 0.8)]);
    assert.deepEqual(targets, [
      { providerEventId: "g1", checkpoint: "t24", hoursToKickoff: 23.2 },
      { providerEventId: "g2", checkpoint: "t1", hoursToKickoff: 0.8 },
    ]);
  });

  void it("a row without a recognised checkpoint is skipped", () => {
    const odd = { ...shadowRow("g3", "t1", 0.5), inputsSnapshot: { checkpoint: "t48" } };
    assert.equal(checkpointTargets([odd]).length, 0);
  });
});

void describe("legacy checkpoint — the row (Task 103)", () => {
  const target = { providerEventId: "g1", checkpoint: "t24" as const, hoursToKickoff: 23.2 };

  void it("is a checkpoint-source legacy forecast for the home side with the checkpoint in its snapshot", () => {
    const row = legacyCheckpointRow(okAnalysis("g1", 5700), target, "legacy-v1", now);
    assert.ok(row);
    assert.equal(row.source, CHECKPOINT_SOURCE);
    assert.equal(row.action, "no_trade");
    assert.equal(row.modelVersion, "legacy-v1");
    assert.equal(row.outcomeIndex, 0);
    assert.equal(row.agentProbabilityBps, 5700);
    assert.equal(row.referenceBookBps, 6000);
    assert.equal(row.userId, null);
    assert.equal(row.afterKickoff, false);
    const snap = row.inputsSnapshot as Record<string, unknown>;
    assert.equal(snap["checkpoint"], "t24");
    assert.equal(snap["hoursToKickoff"], 23.2);
    assert.equal(snap["computedAt"], now.toISOString());
    assert.deepEqual(snap["tool"], {
      name: "mantua_analyze_market",
      args: { providerEventId: "g1", outcomeIndex: 0 },
    });
  });

  void it("a non-ok analysis yields no row", () => {
    assert.equal(
      legacyCheckpointRow({ status: "not_found", note: "no such game" }, target, "legacy-v1", now),
      null,
    );
  });
});

void describe("legacy checkpoint — the recorder (Task 103)", () => {
  void it("writes one row per target and contains a failing game", async () => {
    const inserted: NewForecastRow[] = [];
    const calls: unknown[] = [];
    const result = await recordLegacyCheckpoints(
      {} as never,
      {} as never,
      [shadowRow("g1", "t24", 23.2), shadowRow("g2", "t24", 23.1), shadowRow("g3", "t1", 0.9)],
      now,
      {
        analyze: (args) => {
          calls.push(args);
          const id = (args as { providerEventId: string }).providerEventId;
          if (id === "g2") return Promise.reject(new Error("catalog unavailable"));
          if (id === "g3") return Promise.resolve({ status: "unavailable" });
          return Promise.resolve(okAnalysis(id, 6100));
        },
        insert: (_db, row) => {
          inserted.push(row);
          return Promise.resolve();
        },
        modelVersion: "legacy-v1",
      },
    );
    assert.deepEqual(result, { written: 1, failed: 2 });
    assert.equal(calls.length, 3, "every target is attempted");
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0]?.providerEventId, "g1");
    assert.equal(inserted[0]?.source, CHECKPOINT_SOURCE);
  });

  void it("does nothing with no targets", async () => {
    const result = await recordLegacyCheckpoints({} as never, {} as never, [], now, {
      analyze: () => Promise.reject(new Error("must not be called")),
      insert: () => Promise.reject(new Error("must not be called")),
      modelVersion: "legacy-v1",
    });
    assert.deepEqual(result, { written: 0, failed: 0 });
  });
});
