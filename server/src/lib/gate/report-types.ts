/**
 * Task 011 — the shapes the Stage 1 report reads from committed run files
 * (only the fields it uses), and the source a number links to. Types only.
 */

/** A run file a number came from: its id and its path relative to docs/. */
export interface Source {
  runId: string;
  path: string;
}

type Ci = [number, number];

export interface VaultLine {
  model: string;
  kind: string;
  mode: string;
  coverage: { withMarket: number };
  encompassing: { modelCoef: number; ci: Ci } | null;
  gain: { logLoss: { mean: number; ci: Ci } } | null;
  paired: { n: number; logLoss: { mean: number; ci: Ci } } | null;
  adjusted: { q: Record<"encompassing" | "gain" | "paired", number>; verdict: string };
  scorecard: {
    n: number;
    brier: { value: number };
    slope: { value: number; ci: Ci };
    verdict?: { verdict: string };
  };
}

export interface VaultCell {
  model: string;
  mode: string;
  segment: string;
  value: string;
  n: number;
  gain: { mean: number; p: number; q: number } | null;
  paired: { mean: number; p: number; q: number } | null;
  reading: string;
}

export interface VaultRun extends Source {
  minN: number;
  lines: VaultLine[];
  segmentMap: VaultCell[];
}

interface Interval {
  mean: number;
  lo: number;
  hi: number;
}

/** One Task 009 track-record cell. */
export interface ExplainCell {
  decision: string;
  category: string;
  dominant: string;
  n: number;
  lossDiff: Interval | null;
  clvN: number;
  clv: Interval | null;
  judgement: string;
}

/** What the prospective record still needs (power study, Task 010 criteria). */
export interface PowerNeed {
  label: string;
  n: number;
  about?: string;
}
