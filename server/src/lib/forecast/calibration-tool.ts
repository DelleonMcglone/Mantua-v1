/**
 * Task 119 — `mantua_forecast_calibration`: how Mantua's past forecasts
 * compare with what happened, for the chats' reliability chart.
 *
 * Input: `league` (optional). Output: the
 * record `calibrationRecord` builds (calibration-record.ts) from the
 * ledger read it is given. Read-only.
 */
import { z } from "zod";
import { parseInput } from "../sports/agent-sports-tools.ts";
import { calibrationRecord } from "./calibration-record.ts";
import type { CalibrationRecord } from "./calibration-types.ts";
import type { ScoredRecord } from "./scoring.ts";

const input = z
  .object({
    league: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]{2,20}$/)
      .optional(),
  })
  .strict();

export type CalibrationInput = z.output<typeof input>;

/** The tool input, validated; throws the tools' usual "invalid input" error. */
export const parseCalibrationInput = (raw: unknown): CalibrationInput =>
  parseInput(input, raw, "mantua_forecast_calibration");

export interface CalibrationToolDeps {
  /** The scored ledger, as `/api/calibration` reads it; one league's rows when asked. */
  read: (league?: string) => Promise<ScoredRecord[]>;
}

/**
 * @param deps the ledger read
 * @param raw the tool input
 * @param now the time of the call
 */
export async function forecastCalibrationTool(
  deps: CalibrationToolDeps,
  raw: unknown,
  now: Date,
): Promise<CalibrationRecord> {
  const scope = parseCalibrationInput(raw);
  return calibrationRecord(await deps.read(scope.league), scope, now.getTime());
}
