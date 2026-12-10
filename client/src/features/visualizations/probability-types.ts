/**
 * Tasks 116 and 119 — the matchup probability chart's shape: one row per
 * source of a win probability, each with what it is (its role), the
 * version of the model behind it (data only, never drawn: Task 122) and
 * how far it sits from the sportsbook line, and a status block. No row is
 * an ensemble, and evaluation-only results have none (owner, 2026-12-10).
 */
import type { SourceKind } from "./sources.ts";
import type { Base } from "./visualization-types.ts";

/** What a row's number is. */
export type RowRole =
  /** The sportsbook line: the consensus baseline, not a Mantua price. */
  | "reference"
  /** An open Mantua pool's recent price: a trade fills at it. */
  | "executable"
  /** A Mantua pool price that is closed or stale. */
  | "not tradable"
  /** The model served for this game (the server's statement says which). */
  | "model"
  /** A blend the server computes for display and never trades on. */
  | "display only";

export interface ProbabilityRow {
  sourceKind: SourceKind;
  label: string;
  homeBps: number;
  awayBps: number;
  role: RowRole;
  /** The model or blend version; null for a price. Internal: kept as data, never drawn (Task 122). */
  version: string | null;
  /** This row's home probability minus the sportsbook line's, percentage
   *  points; only for a model or a blend, and only when the line is there. */
  vsLinePoints: number | null;
  /** A price a Mantua trade can fill at now (role "executable"). */
  executable: boolean;
}

export interface MatchupProbability extends Base {
  kind: "matchup_probability";
  home: string;
  away: string;
  rows: ProbabilityRow[];
  /** What is served for this game, in plain sentences. */
  status: string[];
}
