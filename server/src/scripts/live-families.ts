/**
 * Task 010 — the hourly recorder's model runs, isolated so one model's
 * failure cannot take the others down: the nine Task 004–005 models share
 * one series build (one isolated run), and each Task 003 version runs on
 * its own. Every output is checked (a probability strictly inside (0, 1),
 * a game id) and invalid ones are dropped and counted. Each model gets a
 * run record: status, latency, due games, forecasts, invalid outputs.
 */

import type { AdjustContext } from "../lib/adjust/context.ts";
import type { ThreeWaySplit } from "../lib/benchmark/oos.ts";
import { forecasterForVersion } from "../lib/benchmark/version-forecaster.ts";
import { MODEL_VERSIONS } from "../lib/benchmark/versions.ts";
import {
  DECISION_OFFSET_MS,
  type LiveDecision,
  type LiveForecastRow,
} from "../lib/calibration/live.ts";
import { isolate, validForecast, type RunStatus } from "../lib/lifecycle/isolate.ts";
import { buildModelSeries, type ModelExtra } from "../lib/models/model-series.ts";
import { REGISTRY } from "../lib/models/registry.ts";
import type { DB } from "../db/client.ts";
import { recordRuns } from "../lib/lifecycle/store.ts";
import { errorText } from "../lib/error-text.ts";

export interface DueGame {
  gameId: string;
  kickoffMs: number;
}

export interface RunRecord {
  model: string;
  modelVersion: string | null;
  decision: LiveDecision;
  status: RunStatus;
  latencyMs: number;
  due: number;
  forecasts: number;
  invalid: number;
  error: string | null;
}

export interface FamilyInput {
  ctx: AdjustContext;
  extra: ModelExtra;
  season: number;
  mode: LiveDecision;
  due: readonly DueGame[];
  versionOf: (name: string) => string;
  task003Version: string;
  split: ThreeWaySplit;
  /** The `inputs` stamped on each row. */
  inputsFor: (d: DueGame) => Record<string, unknown>;
  timeoutMs: number;
}

const SERIES_MODELS = [...REGISTRY.map((e) => e.name), "v_adjustments"];

export async function forecastFamilies(
  i: FamilyInput,
): Promise<{ rows: LiveForecastRow[]; runs: RunRecord[] }> {
  const rows: LiveForecastRow[] = [];
  const runs: RunRecord[] = [];
  const offset = DECISION_OFFSET_MS[i.mode];
  const collect = (
    model: string,
    version: string,
    preds: ReadonlyMap<string, number>,
    r: { status: RunStatus; latencyMs: number; error: string | null },
  ) => {
    let forecasts = 0;
    let invalid = 0;
    for (const d of i.due) {
      const p = preds.get(d.gameId);
      if (p === undefined) continue;
      if (!validForecast({ pHomeWin: p, gameId: d.gameId })) {
        invalid += 1;
        continue;
      }
      forecasts += 1;
      rows.push({
        model,
        modelVersion: version,
        gameId: d.gameId,
        season: i.season,
        decision: i.mode,
        pHomeWin: p,
        kickoffMs: d.kickoffMs,
        inputs: i.inputsFor(d),
      });
    }
    runs.push({
      model,
      modelVersion: version,
      decision: i.mode,
      status: r.status,
      latencyMs: r.latencyMs,
      due: i.due.length,
      forecasts,
      invalid,
      error: r.error,
    });
  };
  const series = await isolate(
    "task-004-005",
    () => buildModelSeries(i.ctx, i.extra, i.mode, [i.season]),
    i.timeoutMs,
  );
  for (const name of SERIES_MODELS) {
    const s = series.value?.series.find((x) => x.name === name);
    collect(name, i.versionOf(name), new Map(s?.predictions ?? []), series);
  }
  for (const v of Object.values(MODEL_VERSIONS)) {
    const run = await isolate(
      v.name,
      async () => {
        const f = await forecasterForVersion(v, i.ctx.games, i.split, {
          kind: "offset",
          hoursBefore: offset / 3_600_000,
        });
        const out = new Map<string, number>();
        for (const d of i.due) {
          const p = await f.predict(d.gameId, d.kickoffMs - offset);
          if (p) out.set(d.gameId, p.pHomeWin);
        }
        return out;
      },
      i.timeoutMs,
    );
    collect(v.name, i.task003Version, run.value ?? new Map(), run);
  }
  return { rows, runs };
}

/** Writes the run log. It is monitoring: a failure is reported and never stops the forecasts being recorded. */
export async function writeRunLog(
  db: DB,
  runs: readonly RunRecord[],
  runId: string,
  snapshotId: string,
): Promise<void> {
  await recordRuns(
    db,
    runs.map((r) => ({ ...r, runId, snapshotId })),
  ).catch((e: unknown) => {
    console.warn(`run log not written: ${errorText(e).split("\n")[0]}`);
  });
}
