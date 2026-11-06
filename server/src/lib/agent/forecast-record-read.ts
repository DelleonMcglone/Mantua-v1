/**
 * Task 107 (D-143) — the production reader behind the public page's
 * forecast record: the owner's ledger rows joined to their outcomes, the
 * same read the calibration report uses, narrowed to one user. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { readScoredRecords } from "../forecast/calibration-read.ts";
import { forecastTrackRecord } from "./forecast-record.ts";
import type { ForecastTrackRecord } from "./forecast-record-types.ts";

export async function readForecastTrackRecord(
  db: DB,
  userId: string,
): Promise<ForecastTrackRecord> {
  return forecastTrackRecord(await readScoredRecords(db, { userId }));
}
