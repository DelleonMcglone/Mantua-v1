/**
 * Task 119 — the production binding of `mantua_forecast_calibration`: the
 * drizzle ledger read behind the shared cache, one computed answer per
 * league for a minute (the `/api/calibration` feed's own interval), so a
 * chat turn never rescans the ledger another turn just read. Imported by
 * the chat surfaces only; tests use fakes.
 */
import { db } from "../../db/client.ts";
import { sharedCache } from "../shared-cache.ts";
import { readScoredRecords } from "./calibration-read.ts";
import type { CalibrationRecord } from "./calibration-types.ts";
import { forecastCalibrationTool, parseCalibrationInput } from "./calibration-tool.ts";

export const CALIBRATION_TOOL_CACHE_MS = 60_000;

/**
 * @param raw the tool input
 * @param now the time of the call
 */
export async function productionForecastCalibration(
  raw: unknown,
  now: Date,
): Promise<CalibrationRecord> {
  const scope = parseCalibrationInput(raw);
  return sharedCache.getOrCompute(
    `calibration-tool:v1:${scope.league ?? "*"}`,
    CALIBRATION_TOOL_CACHE_MS,
    () =>
      forecastCalibrationTool(
        { read: (league) => readScoredRecords(db, league ? { league } : {}) },
        scope,
        now,
      ),
  );
}
