/**
 * Task 101 — the venue benchmark's report shape. Every field is a count,
 * a score of Mantua's own subject, a paired difference, a gap or an
 * agreement rate; there is deliberately no field for a venue price
 * (D-139 condition 2).
 */

export type Checkpoint = "t24" | "t1";
export const CHECKPOINTS: readonly Checkpoint[] = ["t24", "t1"];
export type Subject = "legacy" | "shadow_elo" | "sportsbook";
export const SUBJECTS: readonly Subject[] = ["legacy", "shadow_elo", "sportsbook"];

/** One venue ledger row, as the benchmark reads it (never serialised). */
export interface VenueLedgerRow {
  providerEventId: string;
  label: Checkpoint;
  homePriceBps: number;
  quarantined: boolean;
}

/** The sportsbook observation at a checkpoint, home perspective. */
export interface BookCheckpointRow {
  providerEventId: string;
  label: Checkpoint;
  homeImpliedBps: number;
}

export interface Comparison {
  subject: Subject;
  n: number;
  subjectBrier: number | null;
  subjectLogLoss: number | null;
  /** Mean per-game (subject − venue) Brier; negative favours the subject. */
  brierDiffVsVenue: number | null;
  brierDiffCi95: [number, number] | null;
  meanAbsGapBps: number | null;
  /** Share of pairs where both sides favour the same team (50/50 on either side excluded). */
  sameFavourite: number | null;
}

export interface CheckpointBenchmark {
  checkpoint: Checkpoint;
  venueGames: number;
  settled: number;
  comparisons: Comparison[];
}

export interface VenueBenchmark {
  venue: "polymarket";
  generatedAt: string;
  termsEffectiveDate: string;
  coverage: {
    rows: number;
    games: number;
    quarantinedRows: number;
    byLabel: Record<string, number>;
  };
  checkpoints: CheckpointBenchmark[];
  disclosure: string;
}

export const DISCLOSURE =
  "Comparison statistics about Mantua's own forecaster only (D-139 condition 2): no venue price or probability series is included or derivable from this report.";
