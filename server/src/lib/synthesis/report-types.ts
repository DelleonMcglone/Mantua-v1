/**
 * Task 008 — the evaluation run's stored shape (schema "synthesis-run/1"),
 * shared by the writer and the Markdown report. Types only.
 */

import type { CvLine } from "./cv.ts";
import type { HeldOut } from "./held-out.ts";
import type { Promotion } from "./promotion.ts";
import type { Swing } from "./registry.ts";
import type { chooseMethod } from "./select.ts";
import type { Gate, MethodName, Weights } from "./types.ts";

export const RUN_SCHEMA = "synthesis-run/1";

export interface FoldLine {
  test: number;
  method: MethodName;
  trainSeasons: number[];
  lambda: string | null;
  weights: Weights;
  cv: CvLine[] | null;
  games: number;
}

export interface ModeRun {
  decision: string;
  gate: Gate;
  studyModels: string[];
  choice: ReturnType<typeof chooseMethod>;
  folds: FoldLine[];
  /** Consecutive-fold weight swings of the stacking methods. */
  swings: { method: MethodName; from: number; to: number; swings: Swing[] }[];
  best: Record<string, string>;
  sets: HeldOut[];
  promotion: { set: string; forecaster: string; result: Promotion }[];
  productionId: string;
}

export interface SynthesisRun {
  schema: string;
  runId: string;
  createdAt: string;
  gateReport: string;
  opts: { seed: number; resamples: number; bootResamples: number };
  decisionMarket: string;
  modes: ModeRun[];
}
