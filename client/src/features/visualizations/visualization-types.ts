/**
 * Task 116 — every visualization the chats can draw, as one discriminated
 * union. An adapter builds these from a validated tool result; a component
 * draws exactly what is here. Nothing in a visualization is written by the
 * model: each number names the source it came from.
 */
import type { SourceKind } from "./sources.ts";
import type { P1Visualization } from "./visualization-types-p1.ts";
import type { ModelVisualization } from "./visualization-types-models.ts";

export type { SourceKind };

export type Phase = "pregame" | "live" | "final" | "postponed";

/** What every visualization states about itself. */
export interface Base {
  /** Stable for a dataset: the same game read twice has one id. */
  id: string;
  title: string;
  /** Where the numbers came from, in words. */
  source: string;
  /** When the data was read or recorded; null when the result did not say. */
  asOf: string | null;
  notes: string[];
}

export interface ProbabilityRow {
  sourceKind: SourceKind;
  label: string;
  homeBps: number;
  awayBps: number;
  /** A price a Mantua trade can fill at now: an open Mantua pool, before
   *  kickoff. A line, a venue quote and a closed pool's price are not. */
  executable: boolean;
}

export interface MatchupProbability extends Base {
  kind: "matchup_probability";
  home: string;
  away: string;
  rows: ProbabilityRow[];
}

export interface ComparisonMetric {
  key: string;
  label: string;
  unit: string;
  decimals: number;
  left: number | null;
  right: number | null;
  lowerIsBetter: boolean;
  /** The games or sample behind each side's value. */
  leftNote: string | null;
  rightNote: string | null;
}

export interface TeamComparison extends Base {
  kind: "team_comparison";
  left: string;
  right: string;
  metrics: ComparisonMetric[];
}

export interface DivergenceRow {
  id: string;
  /** The team the gap is for. */
  outcome: string;
  matchup: string;
  /** Percentage points, signed. */
  gapPoints: number;
  /** What this row is compared with, when rows differ. */
  detail: string | null;
}

export interface Divergence extends Base {
  kind: "divergence";
  /** "A − B", in words: what a positive bar means. */
  comparison: string;
  rows: DivergenceRow[];
}

export interface VenueQuote {
  sourceKind: SourceKind;
  label: string;
  /** Null when the source has no market or could not be read. */
  bps: number | null;
  quoteType: string;
  asOf: string | null;
  live: boolean;
  executable: boolean;
  note: string | null;
}

export interface VenueRow {
  id: string;
  matchup: string;
  /** Every quote in the row is this team to win. */
  outcome: string;
  phase: Phase | null;
  quotes: VenueQuote[];
  /** Every priced quote is in the same state (all pregame, or all in play).
   *  When false the quotes are listed but never drawn on one axis. */
  sameState: boolean;
}

export interface VenueComparison extends Base {
  kind: "venue_comparison";
  rows: VenueRow[];
}

export interface HistoryPoint {
  /** ISO 8601. */
  t: string;
  /** 0 to 1. */
  price: number;
}

export interface HistorySeries {
  key: SourceKind;
  label: string;
  /** Mantua's own pool price, as recorded: past prices, not a current quote. */
  mantuaPool: boolean;
  /** Observed points only, oldest first. */
  points: HistoryPoint[];
  /** How many observations the source holds; more than `points` when only some were sent. */
  observations: number;
}

export interface ProbabilityHistory extends Base {
  kind: "probability_history";
  /** The team every series prices; null when the read did not name it. */
  outcome: string | null;
  series: HistorySeries[];
  /** Where the full chart lives, when the result links one. */
  link: { label: string; path: string } | null;
}

export type Visualization =
  | MatchupProbability
  | TeamComparison
  | Divergence
  | VenueComparison
  | ProbabilityHistory
  | P1Visualization
  | ModelVisualization;

export type VisualizationKind = Visualization["kind"];

export type { Adapter, AdapterContext, StepLike } from "./adapter-types.ts";
export type { EvSimulator, LiveGame, PortfolioExposure } from "./visualization-types-p1.ts";
