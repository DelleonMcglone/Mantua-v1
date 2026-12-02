/**
 * Task 103 (D-142) — the scheduled legacy checkpoint row.
 *
 * The legacy model's ledger rows are written only when someone asks for a
 * view; the shadow model's are written on a schedule. So the promotion
 * gate paired a scheduled Elo number with whatever legacy view traffic had
 * produced, often days earlier. This module writes the legacy estimator's
 * home-side view once per (game, checkpoint), at the same tick the shadow
 * row is written, under source `checkpoint` — an evaluation row, counted
 * nowhere a trading gate reads (shadow-report.ts `EVALUATION_SOURCES`).
 */

import type { DB } from "../../db/client.ts";
import type { NewForecastRow } from "../../db/schema/forecasts.ts";
import { forecastModelVersion } from "../agent-chat.ts";
import { logger } from "../logger.ts";
import { analyzeMarket, type SportsToolsDb } from "../sports/agent-sports-tools.ts";
import { forecastFromAnalysis } from "./forecast-record.ts";
import { insertForecast } from "./forecast-sink.ts";
import type { Checkpoint } from "./team-strength/shadow-elo.ts";
import { CHECKPOINT_SOURCE } from "./team-strength/shadow-report.ts";

export const CHECKPOINT_TOOL = "mantua_analyze_market";

export interface CheckpointTarget {
  providerEventId: string;
  checkpoint: Checkpoint;
  hoursToKickoff: number | null;
}

export interface LegacyCheckpointResult {
  written: number;
  failed: number;
}

/** The (game, checkpoint) pairs this tick's shadow rows cover. */
export function checkpointTargets(shadowRows: readonly NewForecastRow[]): CheckpointTarget[] {
  const out: CheckpointTarget[] = [];
  for (const row of shadowRows) {
    const snap = row.inputsSnapshot as { checkpoint?: unknown; hoursToKickoff?: unknown };
    if (snap.checkpoint !== "t24" && snap.checkpoint !== "t1") continue;
    out.push({
      providerEventId: row.providerEventId,
      checkpoint: snap.checkpoint,
      hoursToKickoff: typeof snap.hoursToKickoff === "number" ? snap.hoursToKickoff : null,
    });
  }
  return out;
}

/** The analyze-tool arguments for one target: the game, home side. */
export function checkpointArgs(target: CheckpointTarget): {
  providerEventId: string;
  outcomeIndex: 0;
} {
  return { providerEventId: target.providerEventId, outcomeIndex: 0 };
}

/**
 * The ledger row for a successful analysis, pure: the ordinary projection
 * of the tool output plus the checkpoint it stands for. Null when the
 * analysis did not produce a probability.
 */
export function legacyCheckpointRow(
  out: Record<string, unknown>,
  target: CheckpointTarget,
  modelVersion: string,
  now: Date,
): NewForecastRow | null {
  const row = forecastFromAnalysis(
    out,
    {
      userId: null,
      sessionId: null,
      source: CHECKPOINT_SOURCE,
      action: "no_trade",
      modelVersion,
      tool: { name: CHECKPOINT_TOOL, args: checkpointArgs(target) },
    },
    now,
  );
  if (!row) return null;
  return {
    ...row,
    inputsSnapshot: {
      ...(row.inputsSnapshot as Record<string, unknown>),
      checkpoint: target.checkpoint,
      hoursToKickoff: target.hoursToKickoff,
      computedAt: now.toISOString(),
    },
  };
}

export interface LegacyCheckpointDeps {
  analyze?: (args: ReturnType<typeof checkpointArgs>) => Promise<Record<string, unknown>>;
  insert?: (db: DB, row: NewForecastRow) => Promise<void>;
  modelVersion?: string;
}

/**
 * Record the legacy view for every shadow row written this tick. One
 * game's failure (estimator error, no probability) is counted and never
 * stops the others; nothing here throws.
 */
export async function recordLegacyCheckpoints(
  db: DB,
  dbx: SportsToolsDb,
  shadowRows: readonly NewForecastRow[],
  now: Date,
  deps: LegacyCheckpointDeps = {},
): Promise<LegacyCheckpointResult> {
  const targets = checkpointTargets(shadowRows);
  if (targets.length === 0) return { written: 0, failed: 0 };
  // The checkpoint scores the deployed estimator against the shadow model,
  // so it reads the estimator itself even while the slot serves the market
  // consensus (D-178); otherwise the legacy side would become the market.
  const analyze =
    deps.analyze ??
    ((args) => analyzeMarket(dbx, args, now, undefined, { evaluateEstimator: true }));
  const insert = deps.insert ?? insertForecast;
  const modelVersion = deps.modelVersion ?? forecastModelVersion();
  let written = 0;
  let failed = 0;
  for (const target of targets) {
    try {
      const row = legacyCheckpointRow(
        await analyze(checkpointArgs(target)),
        target,
        modelVersion,
        now,
      );
      if (!row) {
        failed += 1;
        continue;
      }
      await insert(db, row);
      written += 1;
    } catch (err) {
      failed += 1;
      logger.warn({ err, target }, "legacy checkpoint row failed");
    }
  }
  return { written, failed };
}
