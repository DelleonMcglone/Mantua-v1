/**
 * Task 107 (D-143) — the wire shape of an agent's forecast track record on
 * the public page. Mirrored by the client's `reputation-types.ts`.
 */

import type { CalibrationBin } from "../forecast/scoring.ts";

export interface ForecastTrackRecord {
  version: string;
  sample: {
    records: number;
    views: number;
    scoreable: number;
    pending: number;
    afterKickoff: number;
    voided: number;
    firstAt: string | null;
    latestAt: string | null;
  };
  quality: {
    n: number;
    brier: number | null;
    logLoss: number | null;
    calibrationErrorBps: number | null;
    bins: CalibrationBin[];
  };
  reference: {
    n: number;
    brier: number | null;
    logLoss: number | null;
    /** Mean per-view (agent − reference) Brier on views with a reference; negative favours the agent. */
    pairedBrierDiff: number | null;
    /** The smallest gap a 95% interval could clear at this n. */
    minDetectableDiff: number | null;
  };
  outcomes: { won: number; lost: number; pending: number; voided: number };
  provenance: {
    modelVersions: { modelVersion: string; views: number }[];
    sources: { source: string; views: number }[];
    actions: { action: string; rows: number }[];
  };
  limitations: string[];
}
