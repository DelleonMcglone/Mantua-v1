/**
 * Task 119 — the production binding of `mantua_forecast_calibration`: the
 * drizzle ledger read, held in this process for a minute (the window
 * `/api/calibration` uses). The READ is what is reused, not an answer per
 * input, so no input can force a fresh read or be served another input's
 * answer. Imported by the chat surfaces only; tests call the tool with a
 * fake read.
 */
import { db } from "../../db/client.ts";
import { readScoredRecords } from "./calibration-read.ts";
import { forecastCalibrationTool } from "./calibration-tool.ts";
import type { ScoredRecord } from "./scoring.ts";

const CACHE_MS = 60_000;

/**
 * @param read the ledger read
 * @param clock the time, ms
 * @returns a read that repeats at most once per CACHE_MS; a failed read is not kept
 */
export function heldRead(
  read: () => Promise<ScoredRecord[]>,
  clock: () => number = Date.now,
): () => Promise<ScoredRecord[]> {
  let held: { at: number; rows: Promise<ScoredRecord[]> } | null = null;
  return () => {
    const now = clock();
    if (held && now - held.at < CACHE_MS) return held.rows;
    const mine = { at: now, rows: read() };
    held = mine;
    mine.rows.catch(() => {
      if (held === mine) held = null;
    });
    return mine.rows;
  };
}

const ledger = heldRead(() => readScoredRecords(db, { league: "nfl" }));

/**
 * @param raw the tool input
 * @returns the calibration summary (see calibration-tool.ts)
 */
export function productionForecastCalibration(raw: unknown): Promise<Record<string, unknown>> {
  return forecastCalibrationTool({ read: ledger }, raw, Date.now());
}
