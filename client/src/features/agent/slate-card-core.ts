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

export type Venue = "polymarket" | "kalshi";
export const VENUE_LABEL: Record<Venue, string> = { polymarket: "Polymarket", kalshi: "Kalshi" };

/** Task 111 / 112 — a venue's view of the row's favourite, same team. */
export interface SlateVenueQuote {
  bps: number;
  spreadBps: number | null;
  liquidityUsd: number | null;
  updatedAt: string | null;
  live: boolean;
  url: string;
  /** mantua − venue, points; null while in play. */
  gapPoints: number | null;
  note: string | null;
}

/** Task 112 — one step of the research plan: a question, its free reads, its paid fallbacks. */
export interface FreeSource {
  tool: string;
  args: Record<string, unknown>;
  label: string;
}
export interface PaidSource {
  keyword: string;
  label: string;
}
export interface ResearchStep {
  question: string;
  why: string;
  free: FreeSource[];
  paid: PaidSource[];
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
  /** Task 116 — what `mantuaBps` is: a model's, or the market consensus the
   *  slot serves. Absent on stored cards. */
  mantuaSource?: "model" | "market consensus";
  /** Present only when the scan included the venue (null: no match). */
  polymarket?: SlateVenueQuote | null;
  kalshi?: SlateVenueQuote | null;
}

export interface TopMatchup extends SlateRow {
  label: string;
  marketLine: string;
  mantuaLine: string;
  polymarketLine?: string | null;
  kalshiLine?: string | null;
  /** Task 112 — present for Research further / Audit forecast matchups. */
  researchPlan?: ResearchStep[];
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
  /** Task 113 — Mantua's in-play estimate for the home side and the venues'
   *  in-play prices, compared live against live. */
  mantuaHomeBps?: number | null;
  polymarket?: SlateVenueQuote | null;
  kalshi?: SlateVenueQuote | null;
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
    kalshiMatched?: number | null;
    kalshiNote?: string | null;
    /** "edge" when Mantua's column is the score model's; absent on stored cards. */
    gapName?: "edge" | "gap";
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

/** Task 111 / 112 — the wire shape of `mantua_prediction_market_prices`. */
export interface VenueRowQuote extends SlateVenueQuoteBase {
  gapVsBookPoints: number | null;
  comparison: string;
  spreadLine: string | null;
  totalLine: string | null;
}
type SlateVenueQuoteBase = Omit<SlateVenueQuote, "gapPoints" | "note">;

export interface PredictionMarketRow {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  kickoffEastern: string;
  phase: "pregame" | "live" | "final" | "postponed";
  favorite: string;
  favoriteSide: "home" | "away";
  bookBps: number | null;
  polymarket: VenueRowQuote | null;
  kalshi: VenueRowQuote | null;
  /** Task 113 — Polymarket − Kalshi when both are in the same state. */
  venueGapPoints: number | null;
  venueComparison: "pregame" | "live" | "mixed" | "single" | "none";
  /** D-183 — a soccer game's Draw beside its own book line. */
  draw?: {
    bookBps: number | null;
    polymarket: DrawVenueQuote | null;
    kalshi: DrawVenueQuote | null;
  };
}

export interface DrawVenueQuote {
  bps: number;
  comparison: string;
  gapVsBookPoints: number | null;
}

export interface PredictionMarketResult {
  status?: string;
  source?: string;
  dataCheckedAt: string;
  league: string;
  windowHours: number;
  kickoffFilter: string | null;
  team?: string;
  venues: Venue[];
  venueNotes: Partial<Record<Venue, string>>;
  matched: number;
  games: PredictionMarketRow[];
  unmatched: string[];
  notes: string[];
}

/** Task 112 — the wire shape of `mantua_research_further`. */
export interface Finding {
  source: "Mantua" | "Polymarket" | "Kalshi" | "Mantua pool";
  label: string;
  summary: string;
  ok: boolean;
  data: unknown;
}
export interface ResearchedQuestion {
  question: string;
  why: string;
  status: "answered" | "partial" | "open";
  findings: Finding[];
}
export interface ResearchDossier {
  status?: string;
  providerEventId: string;
  matchup: string;
  team: string;
  opponent: string;
  assessment: BriefAssessment;
  gapPoints: number | null;
  questions: ResearchedQuestion[];
  brief: MatchupBrief;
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
    /** "edge" when the probability is the Mantua score model's; absent on stored briefs. */
    gapName?: "edge" | "gap";
    lineMovement: string;
    mantuaPool: "open" | "not open";
    venueGaps: { polymarket: number | null; kalshi: number | null };
    venueComparison: "pregame" | "live vs live" | "not synchronized" | "none";
  };
  story: string;
  keyFactors: {
    quarterbacks: BriefFactor;
    teamStrength: BriefFactor;
    injuries: BriefFactor;
    venueSchedule: BriefFactor;
    /** Absent on briefs stored before the weather read existed. */
    weather?: BriefFactor;
    /** Absent on briefs stored before these reads existed (2026-11-29). */
    headToHead?: BriefFactor;
    marketReaction?: BriefFactor;
    marketMovement: BriefFactor;
    /** Task 115 — this season's stored games for both teams; absent when not read. */
    season?: BriefFactor;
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
    /** Both sides of a pregame game, the gap side first. Absent on briefs
     *  stored before 2026-11-26. */
    paperSides?: { outcomeIndex: 0 | 1; team: string }[];
    realTradeAvailable: boolean;
    /** Task 112 — the free and paid reads that would settle the open questions. */
    researchPlan: ResearchStep[];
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

/**
 * One team of a game, as the chips name it. A chip is sent as the reader's
 * own words, which an AI model reads, and which teams meet is a feed's: the
 * server finds the game from one name. "A @ B" gives "the B game", "H v A"
 * "the H game"; any other wording is kept as it is. Only for a chat whose
 * results the model does not read.
 */
export function oneTeam(matchup: string): string {
  const usual = matchup.split(/ @ | at /);
  if (usual.length === 2) return `the ${usual[1].trim()} game`;
  const threeWay = matchup.split(" v ");
  return threeWay.length === 2 ? `the ${threeWay[0].trim()} game` : matchup;
}

/** The chip prompts, tied to the actual game. */
export function analyzePrompt(matchup: string): string {
  return `Analyze ${matchup} in depth.`;
}

export function whatWouldChangePrompt(matchup: string): string {
  return `What would change the read on ${matchup}?`;
}

/** A follow-up the server wrote, with a game in it named by one team. */
export function followUpPrompt(text: string): string {
  const m = /^Analyze (.+) in depth\.$/.exec(text);
  return m === null ? text : analyzePrompt(oneTeam(m[1]));
}

/** @param matchup null leaves the game out: the text then names one team only */
export function paperTradePrompt(team: string, matchup: string | null, usd = 25): string {
  return `Paper trade $${String(usd)} on ${team} to win${matchup === null ? "" : ` (${matchup})`} and record your thesis. Do not execute any real trade.`;
}

/** One chip per side the user may paper trade: both sides when the brief
 *  lists them, else the single side an older stored brief suggested. */
export function paperTradeChips(
  decision: Pick<MatchupBrief["decision"], "paperTrade" | "paperSides">,
  matchup: string | null,
): { label: string; text: string }[] {
  const sides =
    decision.paperSides && decision.paperSides.length > 0
      ? decision.paperSides
      : decision.paperTrade
        ? [decision.paperTrade]
        : [];
  return sides.map((s) => ({
    label: `Paper trade ${s.team} ($25)`,
    text: paperTradePrompt(s.team, matchup),
  }));
}

/** "$434k", "$3.1M", "$850", or "—". */
export function usdShort(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${String(Math.round(n / 1_000))}k`;
  return `$${String(Math.round(n))}`;
}

/** Task 113 — "Polymarket +2.0 · Kalshi −1.5 (live vs live)" or null. */
export function venueGapLine(snapshot: {
  venueGaps: { polymarket: number | null; kalshi: number | null };
  venueComparison: string;
}): string | null {
  const parts = (["polymarket", "kalshi"] as const)
    .filter((v) => snapshot.venueGaps[v] !== null)
    .map((v) => `${VENUE_LABEL[v]} ${gapLabel(snapshot.venueGaps[v])}`);
  if (parts.length === 0) {
    return snapshot.venueComparison === "not synchronized"
      ? "not synchronized — venue in play, Mantua's feed pregame"
      : null;
  }
  return `${parts.join(" · ")} (${snapshot.venueComparison})`;
}

/** Whether the slate was scanned with Polymarket included. */
export function hasPolymarket(slate: Pick<SlateResult, "header">): boolean {
  return typeof slate.header.polymarketMatched === "number";
}

export function hasKalshi(slate: Pick<SlateResult, "header">): boolean {
  return typeof slate.header.kalshiMatched === "number";
}

export function predictionMarketsPrompt(matchup: string): string {
  return `What do Polymarket and Kalshi say about ${matchup}, and how do they compare with the sportsbook line?`;
}

/** Task 112 — Research further is a workflow: the chip runs it. */
export function isResearchAssessment(a: SlateAssessment | BriefAssessment | null): boolean {
  return a === "Research further" || a === "Audit forecast";
}

export function researchFurtherPrompt(matchup: string): string {
  return `Research ${matchup} further: run Mantua's checks and the Polymarket and Kalshi prices, and say which questions stay open. No real trades.`;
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
