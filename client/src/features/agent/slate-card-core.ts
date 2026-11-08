/**
 * Task 110 — the wire shapes of `mantua_slate_intelligence` and the
 * `brief` block of `mantua_analyze_market`, plus the small pure helpers the
 * cards use (gap and priority labels, the prompts the follow-up chips send).
 * Kept free of React so the rules are unit-tested.
 */

export type ResearchPriority = "High" | "Medium" | "Low";
export type SlateAssessment = "Research further" | "Audit forecast" | "Monitor" | "Pass";
export type BriefAssessment =
  | "Audit forecast"
  | "Research further"
  | "Monitor"
  | "Paper trade"
  | "Pass";

/** Task 111 — Polymarket's view of the row's favourite, same team. */
export interface SlatePolymarket {
  bps: number;
  spreadBps: number | null;
  liquidityUsd: number | null;
  updatedAt: string | null;
  live: boolean;
  url: string;
  /** mantua − polymarket, points; null while in play. */
  gapPoints: number | null;
  note: string | null;
}

export interface SlateRow {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  phase: "pregame" | "live" | "final" | "postponed";
  favorite: string | null;
  referenceBps: number | null;
  referenceSource: "book" | "pool" | null;
  mantuaBps: number | null;
  gapPoints: number | null;
  priority: ResearchPriority | null;
  assessment: SlateAssessment | null;
  confidence: "low" | "medium" | "high" | null;
  dataQuality: "complete" | "partial" | "unverified";
  mantuaMarketOpen: boolean;
  /** Present only when the scan included Polymarket (null: no match). */
  polymarket?: SlatePolymarket | null;
}

export interface TopMatchup extends SlateRow {
  label: string;
  marketLine: string;
  mantuaLine: string;
  polymarketLine?: string | null;
  whyDisagree: string[];
  whatToVerify: string;
  nextAction: string;
}

export interface LiveRow {
  providerEventId: string;
  matchup: string;
  score: string;
  status: string;
  note: string;
}

export interface SlateResult {
  status?: string;
  header: {
    title: string;
    dateLabel: string;
    dataCheckedAt: string;
    dataAsOf: string | null;
    counts: { scheduled: number; live: number; completed: number; postponed: number };
    mantuaMarketsOpen: number;
    kickoffFilter?: string | null;
    /** Task 111 — games matched on Polymarket; null or absent when not requested. */
    polymarketMatched?: number | null;
    polymarketNote?: string | null;
  };
  bottomLine: string;
  overview: SlateRow[];
  topMatchups: TopMatchup[];
  otherGames: { providerEventId: string; matchup: string; line: string }[];
  live: LiveRow[];
  completed: LiveRow[];
  takeaway: { focus: string; couldChange: string; nextStep: string };
  followUps: string[];
  notes: string[];
}

/** Task 111 — the wire shape of `mantua_polymarket_prices`. */
export interface PolymarketPriceRow {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  kickoffEastern: string;
  phase: "pregame" | "live" | "final" | "postponed";
  favorite: string;
  favoriteSide: "home" | "away";
  polymarketBps: number;
  homeBps: number;
  awayBps: number;
  spreadBps: number | null;
  liquidityUsd: number | null;
  volumeUsd: number | null;
  updatedAt: string | null;
  live: boolean;
  url: string;
  bookBps: number | null;
  gapVsBookPoints: number | null;
  comparison: string;
}

export interface PolymarketResult {
  status?: string;
  source?: string;
  dataCheckedAt: string;
  league: string;
  windowHours: number;
  kickoffFilter: string | null;
  team?: string;
  matched: number;
  games: PolymarketPriceRow[];
  unmatched: string[];
  notes: string[];
}

export interface BriefFactor {
  text: string;
  state: "confirmed" | "interpreted" | "unverified";
}

export interface MatchupBrief {
  status: "pregame" | "live" | "final" | "postponed";
  kickoffEastern: string;
  dataFreshness: string;
  snapshot: {
    moneyline: string;
    spread: string;
    total: string;
    bookProbability: string;
    mantuaProbability: string;
    gapPoints: number | null;
    lineMovement: string;
    mantuaPool: "open" | "not open";
  };
  story: string;
  keyFactors: {
    quarterbacks: BriefFactor;
    teamStrength: BriefFactor;
    injuries: BriefFactor;
    venueSchedule: BriefFactor;
    marketMovement: BriefFactor;
  };
  whyDisagree: {
    drivers: { factor: string; effectPoints: number; detail: string }[];
    hypotheses: string[];
    calibrationNote: string;
  };
  invalidators: string[];
  confidence: {
    forecastCalibration: string;
    dataQuality: "complete" | "partial" | "stale" | "unverified";
    dataQualityReasons: string[];
    marketComparison: "synchronized" | "not synchronized" | "reference only";
    unresolved: string[];
  };
  decision: {
    assessment: BriefAssessment;
    reason: string;
    nextStep: string;
    paperTrade: { providerEventId: string; outcomeIndex: 0 | 1; team: string } | null;
    realTradeAvailable: boolean;
  };
}

export const pctOf = (bps: number | null): string =>
  bps === null ? "—" : `${(bps / 100).toFixed(1)}%`;

/** "+16.3" / "−29.1" / "0.0", or "—" when unknown. */
export function gapLabel(points: number | null): string {
  if (points === null) return "—";
  if (points === 0) return "0.0";
  return `${points > 0 ? "+" : "−"}${Math.abs(points).toFixed(1)}`;
}

export type Tone = "up" | "down" | "warn" | "neutral";

export function priorityTone(p: ResearchPriority | null): Tone {
  return p === "High" ? "warn" : p === "Medium" ? "up" : "neutral";
}

/** The vocabulary is research, not betting: no tone reads as "go". */
export function assessmentTone(a: SlateAssessment | BriefAssessment | null): Tone {
  switch (a) {
    case "Audit forecast":
    case "Research further":
      return "warn";
    case "Paper trade":
    case "Monitor":
      return "up";
    default:
      return "neutral";
  }
}

export function factorStateLabel(state: BriefFactor["state"]): string {
  return state === "confirmed" ? "confirmed" : state === "interpreted" ? "model" : "unverified";
}

/** The chip prompts, tied to the actual matchup. */
export function analyzePrompt(matchup: string): string {
  return `Analyze ${matchup} in depth.`;
}

export function paperTradePrompt(team: string, matchup: string, usd = 25): string {
  return `Paper trade $${String(usd)} on ${team} to win (${matchup}) and record your thesis. Do not execute any real trade.`;
}

/** "$434k", "$3.1M", "$850", or "—". */
export function usdShort(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${String(Math.round(n / 1_000))}k`;
  return `$${String(Math.round(n))}`;
}

/** Whether the slate was scanned with Polymarket included. */
export function hasPolymarket(slate: Pick<SlateResult, "header">): boolean {
  return typeof slate.header.polymarketMatched === "number";
}

export function polymarketPrompt(matchup: string): string {
  return `What does Polymarket say about ${matchup}, and how does it compare with the sportsbook line?`;
}

export function referenceLabel(source: "book" | "pool" | null): string {
  return source === "pool" ? "Pool" : source === "book" ? "Book" : "—";
}

export function kickoffShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
}

export function timeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
