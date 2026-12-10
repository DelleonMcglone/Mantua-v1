/**
 * Task 110 — structured slate intelligence, the pure half.
 *
 * Turns one window of games and their `mantua_analyze_market` reads into
 * the response the owner's spec asks for: conclusion first, a like-for-like
 * table (the sportsbook favourite, the book's probability and Mantua's for
 * the SAME team), up to three matchups ranked by research importance rather
 * than gap size, pregame kept apart from live and completed games, and a
 * takeaway with contextual next steps. Nothing here is a forecast: it
 * arranges what the estimator already said and names what is missing.
 *
 * Rules carried in code (spec §1, §6): a gap is a research priority, never
 * an edge; a live game is never ranked against a pregame book line; a
 * missing line or injury detail is reported as unavailable, not guessed;
 * a Mantua market is called executable only when one is open.
 */

import type { EventRow } from "./agent-sports-tools.ts";
import { easternMinutesOfDay, phaseOf, type GamePhase } from "./kickoff-context.ts";
import {
  PREDICTION_MARKET_NOTES,
  synchronized,
  VENUE_LABEL,
  venueQuoteFor,
  type Venue,
  type VenueGame,
  type VenueQuote,
} from "./prediction-markets.ts";
import { researchPlan, type ResearchStep } from "./research-plan.ts";

export type ResearchPriority = "High" | "Medium" | "Low";
export type SlateAssessment = "Research further" | "Audit forecast" | "Monitor" | "Pass";
export type DataQuality = "complete" | "partial" | "unverified";

/** The slice of an analyzeMarket result the slate reads (home side). */
export interface SlateAnalysis {
  /** Beta iteration 5 — Mantua's probability is the score model's, so the
   *  gap to the reference is the edge. Absent on older shapes. */
  scored?: boolean;
  /** Task 116 — what `mantuaHomeBps` is: a model's, or the market consensus
   *  the slot serves. Absent on older shapes. */
  mantuaSource?: "model" | "market consensus";
  mantuaHomeBps: number;
  bookHomeBps: number | null;
  poolHomeBps: number | null;
  poolAgeSeconds: number | null;
  marketOpen: boolean;
  liquidityUsdc: number | null;
  confidence: "low" | "medium" | "high";
  evidence: { factor: string; detail: string; effectBps: number }[];
  riskFactors: string[];
  /** Standings known for both sides. */
  recordsKnown: boolean;
  /** Any quarterback on either injury report. */
  quarterbackFlag: boolean;
  injuryCount: number;
}

export interface SlateGameInput {
  event: EventRow;
  analysis: SlateAnalysis | null;
  /** Task 111 / 112 — the matched venue game when the caller asked for it
   *  (undefined: not requested; null: requested, no match). */
  polymarket?: VenueGame | null;
  kalshi?: VenueGame | null;
}

/** Task 111 / 112 — a venue's view of the row's favourite, same team. */
export interface SlateVenueQuote extends VenueQuote {
  /** mantua − venue for the favourite, points; null while in play. */
  gapPoints: number | null;
  /** Why the gap is null, when it is. */
  note: string | null;
}

export interface SlateRow {
  providerEventId: string;
  matchup: string;
  kickoffUtc: string;
  phase: GamePhase;
  /** The side the sportsbook favours (or the pool, when no book line). */
  favorite: string | null;
  favoriteSide: "home" | "away" | null;
  /** Reference probability for the favourite, bps. */
  referenceBps: number | null;
  referenceSource: "book" | "pool" | null;
  /** Mantua's probability for the SAME team, bps. */
  mantuaBps: number | null;
  /** mantua − reference, percentage points, one decimal. */
  gapPoints: number | null;
  priority: ResearchPriority | null;
  assessment: SlateAssessment | null;
  confidence: "low" | "medium" | "high" | null;
  dataQuality: DataQuality;
  mantuaMarketOpen: boolean;
  /** Task 116 — what `mantuaBps` is; absent when the analysis did not say. */
  mantuaSource?: "model" | "market consensus";
  /** Task 111 / 112 — present only when the scan was asked to include the venue. */
  polymarket?: SlateVenueQuote | null;
  kalshi?: SlateVenueQuote | null;
}

export interface TopMatchup extends SlateRow {
  label: string;
  marketLine: string;
  mantuaLine: string;
  /** Task 111 / 112 — "Polymarket: Seahawks 91.5% …" when included and matched. */
  polymarketLine: string | null;
  kalshiLine: string | null;
  /** Task 112 — the free and paid reads that would settle the disagreement. */
  researchPlan: ResearchStep[];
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
  /** Task 113 — Mantua's in-play estimate for the home side, bps. */
  mantuaHomeBps?: number | null;
  /** Task 113 — the venues' in-play prices for the home side, compared
   *  live against live (present only when the scan included the venue). */
  polymarket?: SlateVenueQuote | null;
  kalshi?: SlateVenueQuote | null;
}

export interface SlateIntelligence {
  header: {
    title: string;
    dateLabel: string;
    dataCheckedAt: string;
    dataAsOf: string | null;
    counts: { scheduled: number; live: number; completed: number; postponed: number };
    mantuaMarketsOpen: number;
    /** Task 111 — "Kickoffs after 4:00 PM ET" when the caller narrowed the slate. */
    kickoffFilter: string | null;
    /** Task 111 / 112 — games matched on the venue; null when not requested. */
    polymarketMatched: number | null;
    kalshiMatched: number | null;
    /** Why a venue is missing when it was requested (fetch failed). */
    polymarketNote: string | null;
    kalshiNote: string | null;
    /** Beta iteration 5 — "edge" when the pregame rows carry the Mantua
     *  score model's probability (the gap column is then the edge). */
    gapName: "edge" | "gap";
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

const ET = "America/New_York";
const pct = (bps: number): string => `${(bps / 100).toFixed(1)}%`;
const pts = (p: number): string => `${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}`;
const usd = (n: number): string =>
  n >= 1_000_000
    ? `$${(n / 1_000_000).toFixed(1)}M`
    : n >= 1_000
      ? `$${Math.round(n / 1_000).toString()}k`
      : `$${Math.round(n).toString()}`;

/** "4:00 PM" from Eastern minutes after midnight. */
export function clockLabel(minutes: number): string {
  const h24 = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12)}:${String(m).padStart(2, "0")} ${h24 < 12 ? "AM" : "PM"}`;
}

/** The header label for a kickoff window, or null when there is none. */
export function kickoffFilterLabel(after: number | null, before: number | null): string | null {
  if (after === null && before === null) return null;
  if (after !== null && before !== null)
    return `Kickoffs between ${clockLabel(after)} and ${clockLabel(before)} ET`;
  if (after !== null) return `Kickoffs at or after ${clockLabel(after)} ET`;
  return `Kickoffs before ${clockLabel(before ?? 0)} ET`;
}

/**
 * Task 111 — keep the games whose Eastern kickoff clock falls inside the
 * window. "After 4pm" keeps a 4:05 kickoff; the test is on the clock, not
 * the calendar day, so an 8:20 PM game is "after 4pm" on any Sunday.
 */
export function filterByEasternKickoff<T extends { startsAt: Date }>(
  events: readonly T[],
  after: number | null,
  before: number | null,
): T[] {
  if (after === null && before === null) return [...events];
  return events.filter((e) => {
    const m = easternMinutesOfDay(e.startsAt);
    return (after === null || m >= after) && (before === null || m <= before);
  });
}

/** Parse the analyzeMarket output (home side) into the slice the slate needs. */
export function slateAnalysisFrom(a: Record<string, unknown> | null): SlateAnalysis | null {
  if (!a || a["status"] !== "ok") return null;
  const analysis = a["analysis"] as
    | {
        probabilityBps: number;
        confidence: "low" | "medium" | "high";
        evidence: { factor: string; detail: string; effectBps: number }[];
        riskFactors: string[];
      }
    | undefined;
  if (!analysis) return null;
  const side = a["side"] === "away" ? "away" : "home";
  const flip = (bps: number | null): number | null =>
    bps === null ? null : side === "home" ? bps : 10_000 - bps;
  const book = a["bookLine"] as { impliedProbabilityBps: number } | null | undefined;
  const market = a["market"] as {
    impliedProbabilityBps: number | null;
    priceAgeSeconds: number | null;
    liquidityUsdc: number | null;
    state?: string;
  } | null;
  // The slate reads the game's one snapshot (game-snapshot.ts): the same
  // standings and the same roster-checked injury lists the brief and the
  // dossier state. It never reads the estimator's own inputs.
  const snapshot = a["snapshot"] as
    | {
        home: { record: unknown; injuries: { position: string | null }[] };
        away: { record: unknown; injuries: { position: string | null }[] };
      }
    | undefined;
  const injuries = [...(snapshot?.home.injuries ?? []), ...(snapshot?.away.injuries ?? [])];
  const servedBy = (a["production"] as { source?: unknown } | undefined)?.source;
  return {
    scored: (a["score"] as { status?: string } | undefined)?.status === "ok",
    ...(servedBy === "model" || servedBy === "market consensus" ? { mantuaSource: servedBy } : {}),
    mantuaHomeBps: flip(analysis.probabilityBps) as number,
    bookHomeBps: flip(book?.impliedProbabilityBps ?? null),
    poolHomeBps: flip(market?.impliedProbabilityBps ?? null),
    poolAgeSeconds: market?.priceAgeSeconds ?? null,
    marketOpen: market !== null && market.state === "OPEN",
    liquidityUsdc: market?.liquidityUsdc ?? null,
    confidence: analysis.confidence,
    evidence: analysis.evidence,
    riskFactors: analysis.riskFactors,
    recordsKnown: Boolean(snapshot?.home.record) && Boolean(snapshot?.away.record),
    quarterbackFlag: injuries.some((i) => (i.position ?? "").toUpperCase() === "QB"),
    injuryCount: injuries.length,
  };
}

/** Spec §1.4 and §1.5: priority weighs the gap by confidence and data completeness. */
export function researchPriority(
  gapPoints: number,
  confidence: "low" | "medium" | "high",
  dataQuality: DataQuality,
): ResearchPriority {
  const weight =
    (confidence === "high" ? 1 : confidence === "medium" ? 0.85 : 0.6) *
    (dataQuality === "complete" ? 1 : dataQuality === "partial" ? 0.75 : 0.5);
  const score = Math.abs(gapPoints) * weight;
  if (score >= 10) return "High";
  if (score >= 4.5) return "Medium";
  return "Low";
}

/** What to do with a pregame gap — never "bet". */
export function assessmentFor(gapPoints: number, priority: ResearchPriority): SlateAssessment {
  // A twenty-point disagreement with a sportsbook is far more often a
  // model input to audit than a mispricing (the D-144 confidence read).
  if (Math.abs(gapPoints) >= 20) return "Audit forecast";
  if (priority === "High") return "Research further";
  if (priority === "Medium") return "Monitor";
  return "Pass";
}

export function dataQualityOf(a: SlateAnalysis): DataQuality {
  if (!a.recordsKnown) return "partial";
  if (a.poolHomeBps !== null && a.poolAgeSeconds !== null && a.poolAgeSeconds > 15 * 60) {
    return "partial";
  }
  return "complete";
}

const dominantFactor = (a: SlateAnalysis): string | null =>
  [...a.evidence].sort((x, y) => Math.abs(y.effectBps) - Math.abs(x.effectBps)).at(0)?.factor ??
  null;

/** The research label: what the disagreement is about. */
export function researchLabel(row: SlateRow, a: SlateAnalysis, event: EventRow): string {
  const f = dominantFactor(a);
  const fav = row.favorite ?? event.homeTeam;
  if (f === "injuries") return `${fav} injury assumptions`;
  if (f === "season record" || f === "point differential" || f === "recent form") {
    return "Team-strength disagreement";
  }
  if (f === "venue") {
    return row.favoriteSide === "away" && (row.gapPoints ?? 0) < 0
      ? "Home underdog assessment"
      : "Home-field assumption";
  }
  if (f === "head-to-head") return "Head-to-head weighting";
  return "Model vs market";
}

export function whatToVerify(a: SlateAnalysis): string {
  const f = dominantFactor(a);
  const qb = a.quarterbackFlag ? " Confirm the quarterback situation first." : "";
  if (f === "injuries") {
    return `Verify the injured players, their roles, and whether the sportsbook has already priced in the absences.${qb}`;
  }
  if (f === "season record" || f === "point differential" || f === "recent form") {
    return `Check opponent-adjusted team strength, the quarterback matchup and the model's record weighting.${qb}`;
  }
  if (f === "venue")
    return `Verify the home-field adjustment and whether rest or travel supports it.${qb}`;
  if (f === "head-to-head")
    return `Check whether the head-to-head sample is recent enough to matter.${qb}`;
  return `Verify the inputs behind the estimate against the market's view.${qb}`;
}

function rowFor(input: SlateGameInput, nowMs: number): SlateRow {
  const { event, analysis: a } = input;
  const hours = (event.startsAt.getTime() - nowMs) / 3_600_000;
  const phase = phaseOf(event.status, hours);
  const base: SlateRow = {
    providerEventId: event.providerEventId,
    matchup: `${event.awayTeam} @ ${event.homeTeam}`,
    kickoffUtc: event.startsAt.toISOString(),
    phase,
    favorite: null,
    favoriteSide: null,
    referenceBps: null,
    referenceSource: null,
    mantuaBps: null,
    gapPoints: null,
    priority: null,
    assessment: null,
    confidence: a?.confidence ?? null,
    dataQuality: a ? dataQualityOf(a) : "unverified",
    mantuaMarketOpen: a?.marketOpen ?? false,
    ...(input.polymarket === undefined ? {} : { polymarket: null }),
    ...(input.kalshi === undefined ? {} : { kalshi: null }),
  };
  if (!a) return base;
  // Like with like: the book is the reference while no pool exists; a pool
  // price is the market's own view once there is one.
  const refHome = a.poolHomeBps ?? a.bookHomeBps;
  const source: "book" | "pool" | null =
    a.poolHomeBps !== null ? "pool" : a.bookHomeBps !== null ? "book" : null;
  if (refHome === null || source === null) return base;
  const favoriteSide: "home" | "away" = refHome >= 5000 ? "home" : "away";
  const referenceBps = favoriteSide === "home" ? refHome : 10_000 - refHome;
  const mantuaBps = favoriteSide === "home" ? a.mantuaHomeBps : 10_000 - a.mantuaHomeBps;
  const gapPoints = Math.round((mantuaBps - referenceBps) / 10) / 10;
  const dataQuality = dataQualityOf(a);
  const pregame = phase === "pregame";
  const priority = pregame ? researchPriority(gapPoints, a.confidence, dataQuality) : null;
  return {
    ...base,
    favorite: favoriteSide === "home" ? event.homeTeam : event.awayTeam,
    favoriteSide,
    referenceBps,
    referenceSource: source,
    mantuaBps,
    gapPoints,
    priority,
    assessment: priority ? assessmentFor(gapPoints, priority) : null,
    dataQuality,
    ...(a.mantuaSource ? { mantuaSource: a.mantuaSource } : {}),
    ...(input.polymarket === undefined
      ? {}
      : { polymarket: venueColumn(input.polymarket, favoriteSide, mantuaBps, phase) }),
    ...(input.kalshi === undefined
      ? {}
      : { kalshi: venueColumn(input.kalshi, favoriteSide, mantuaBps, phase) }),
  };
}

/**
 * Same team as the favourite, like with like (Task 113): a pregame venue
 * price against Mantua's pregame estimate; an in-play venue price against
 * Mantua's in-play estimate; nothing across states.
 */
export function venueColumn(
  g: VenueGame | null,
  side: "home" | "away",
  mantuaBps: number,
  phase: GamePhase,
): SlateVenueQuote | null {
  if (!g) return null;
  const q = venueQuoteFor(g, side);
  const sync = synchronized(g, phase);
  return {
    ...q,
    gapPoints: sync === null ? null : Math.round((mantuaBps - q.bps) / 10) / 10,
    note:
      sync === "pregame"
        ? null
        : sync === "live"
          ? `Live vs live: Mantua's in-play estimate against ${VENUE_LABEL[g.venue]}'s in-play price, both as of this scan; not a pregame comparison.`
          : g.live
            ? `${VENUE_LABEL[g.venue]} marks this game in play while Mantua's feed still says pregame: not synchronized, no gap.`
            : "Game is over or postponed on Mantua's feed: no comparison.",
  };
}

function venueLineFor(r: SlateRow, venue: Venue): string | null {
  const p = r[venue];
  if (p === undefined || p === null) return null;
  const name = VENUE_LABEL[venue];
  const parts = [`${name}: ${r.favorite ?? "—"} ${pct(p.bps)} (mid`];
  if (p.liquidityUsd !== null) parts.push(`, ${usd(p.liquidityUsd)} liquidity`);
  parts.push(")");
  if (p.gapPoints !== null) parts.push(`; Mantua ${pts(p.gapPoints)} vs ${name}`);
  if (p.live) parts.push("; live — in-play price, not compared");
  return `${parts.join("")}.`;
}

/** Task 112 — the slate's research plan for a top matchup, from the same signals. */
function planFor(r: SlateRow, a: SlateAnalysis | null, event: EventRow): ResearchStep[] {
  if (!a) return [];
  const drivers = [...a.evidence]
    .sort((x, y) => Math.abs(y.effectBps) - Math.abs(x.effectBps))
    .map((e) => e.factor);
  const unresolved = [
    ...(a.quarterbackFlag ? ["Starting quarterback confirmation"] : []),
    ...(drivers[0] === "injuries" ? ["Whether the book has priced the listed absences"] : []),
    ...(a.poolHomeBps === null ? ["Line movement since open"] : []),
  ];
  const favTeam = r.favorite ?? event.homeTeam;
  const other = favTeam === event.homeTeam ? event.awayTeam : event.homeTeam;
  return researchPlan({
    team: favTeam,
    opponent: other,
    unresolved,
    drivers,
    dataQualityReasons: a.recordsKnown ? [] : ["standings missing for a side"],
    poolOpen: a.marketOpen,
  });
}

const PRIORITY_RANK: Record<ResearchPriority, number> = { High: 0, Medium: 1, Low: 2 };

function dateLabel(nowMs: number): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZoneName: "short",
  }).format(new Date(nowMs));
}

function kickoffLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: ET,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
}

function scoreLine(e: EventRow): string {
  if (e.homeScore === null || e.awayScore === null) return "score unavailable";
  return `${e.awayTeam} ${String(e.awayScore)} – ${e.homeTeam} ${String(e.homeScore)}`;
}

export interface SlateBuildOptions {
  league: string;
  nowMs: number;
  dataAsOf: string | null;
  /** Task 111 — the Eastern kickoff window the caller applied, if any. */
  kickoffAfter?: number | null;
  kickoffBefore?: number | null;
  /** Task 111 / 112 — set when the caller asked for the venue; the note says
   *  why it is missing when the fetch failed. */
  polymarket?: { requested: boolean; note: string | null };
  kalshi?: { requested: boolean; note: string | null };
}

export function buildSlateIntelligence(
  games: readonly SlateGameInput[],
  opts: SlateBuildOptions,
): SlateIntelligence {
  const polyRequested = opts.polymarket?.requested ?? false;
  const kalshiRequested = opts.kalshi?.requested ?? false;
  const rows = games.map((g) => rowFor(g, opts.nowMs));
  const byId = new Map(games.map((g) => [g.event.providerEventId, g]));
  const pregame = rows
    .filter((r) => r.phase === "pregame")
    .sort(
      (x, y) =>
        PRIORITY_RANK[x.priority ?? "Low"] - PRIORITY_RANK[y.priority ?? "Low"] ||
        Math.abs(y.gapPoints ?? 0) - Math.abs(x.gapPoints ?? 0) ||
        x.kickoffUtc.localeCompare(y.kickoffUtc),
    );
  const liveRows = rows.filter((r) => r.phase === "live");
  const finalRows = rows.filter((r) => r.phase === "final");
  const postponed = rows.filter((r) => r.phase === "postponed");
  const marketsOpen = rows.filter((r) => r.mantuaMarketOpen).length;

  const liveNote =
    "Live game — Mantua's in-play estimate is compared only with in-play prices (Polymarket and Kalshi, live vs live), never with the pregame book line.";
  const live: LiveRow[] = liveRows.map((r) => {
    const g = byId.get(r.providerEventId);
    const e = g?.event;
    const a = g?.analysis ?? null;
    return {
      providerEventId: r.providerEventId,
      matchup: r.matchup,
      score: e ? scoreLine(e) : "score unavailable",
      status: "live",
      note: liveNote,
      mantuaHomeBps: a?.mantuaHomeBps ?? null,
      ...(g?.polymarket === undefined
        ? {}
        : { polymarket: a ? venueColumn(g.polymarket, "home", a.mantuaHomeBps, "live") : null }),
      ...(g?.kalshi === undefined
        ? {}
        : { kalshi: a ? venueColumn(g.kalshi, "home", a.mantuaHomeBps, "live") : null }),
    };
  });
  const completed: LiveRow[] = [...finalRows, ...postponed].map((r) => {
    const e = byId.get(r.providerEventId)?.event;
    return {
      providerEventId: r.providerEventId,
      matchup: r.matchup,
      score: e ? scoreLine(e) : "score unavailable",
      status: r.phase === "final" ? "final" : "postponed",
      note:
        r.phase === "final"
          ? "Completed — no pregame comparison."
          : "Postponed — market would void.",
    };
  });

  // Top three by research importance, not by gap alone.
  const top: TopMatchup[] = pregame
    .filter((r) => r.gapPoints !== null && r.priority !== "Low")
    .slice(0, 3)
    .map((r) => {
      const g = byId.get(r.providerEventId);
      const a = g?.analysis ?? null;
      const label = a && g ? researchLabel(r, a, g.event) : "Model vs market";
      const ref = r.referenceSource === "pool" ? "Mantua pool" : "Sportsbook";
      const drivers = a
        ? [...a.evidence]
            .sort((x, y) => Math.abs(y.effectBps) - Math.abs(x.effectBps))
            .slice(0, 2)
            .map((e) => `${e.factor}: ${e.detail}`)
        : [];
      return {
        ...r,
        label,
        marketLine: `${ref}: ${r.favorite ?? "—"} ${pct(r.referenceBps ?? 0)} to win${
          r.referenceSource === "book" ? " (vig removed; reference, not executable)" : ""
        }.`,
        mantuaLine: `Mantua: ${r.favorite ?? "—"} ${pct(r.mantuaBps ?? 0)}; ${pts(r.gapPoints ?? 0)}-point difference.`,
        polymarketLine: venueLineFor(r, "polymarket"),
        kalshiLine: venueLineFor(r, "kalshi"),
        researchPlan:
          r.assessment === "Research further" || r.assessment === "Audit forecast"
            ? g
              ? planFor(r, a, g.event)
              : []
            : [],
        whyDisagree: drivers,
        whatToVerify: a ? whatToVerify(a) : "The analysis was unavailable for this game.",
        nextAction: `Analyze ${r.matchup} in depth.`,
      };
    });
  const topIds = new Set(top.map((t) => t.providerEventId));
  const otherGames = pregame
    .filter((r) => !topIds.has(r.providerEventId))
    .map((r) => ({
      providerEventId: r.providerEventId,
      matchup: r.matchup,
      line:
        r.referenceBps === null || r.mantuaBps === null
          ? `${kickoffLabel(r.kickoffUtc)} · no verified price yet.`
          : `${kickoffLabel(r.kickoffUtc)} · ${r.favorite ?? "—"} ${pct(r.referenceBps)} vs Mantua ${pct(r.mantuaBps)} (${pts(r.gapPoints ?? 0)}) · ${r.assessment ?? "—"}.`,
    }));

  // Bottom line: two or three sentences, conclusion first.
  const bigFavourites = pregame.filter((r) => (r.referenceBps ?? 0) >= 7000);
  const wide = pregame.filter((r) => Math.abs(r.gapPoints ?? 0) >= 10);
  const sentences: string[] = [];
  sentences.push(
    `${String(pregame.length)} pregame ${pregame.length === 1 ? "game" : "games"} on the board${
      liveRows.length ? `, ${String(liveRows.length)} live` : ""
    }${finalRows.length ? `, ${String(finalRows.length)} completed` : ""}.`,
  );
  if (bigFavourites.length > 0) {
    sentences.push(
      `The book has ${bigFavourites
        .slice(0, 3)
        .map((r) => `${r.favorite ?? "—"} (${pct(r.referenceBps ?? 0)})`)
        .join(", ")} as the heaviest favourite${bigFavourites.length > 1 ? "s" : ""}.`,
    );
  }
  if (wide.length > 0) {
    sentences.push(
      `Mantua disagrees with the reference by ten points or more on ${String(wide.length)} ${
        wide.length === 1 ? "game" : "games"
      } — research priorities, not edges${
        wide.some((r) => (r.assessment ?? "") === "Audit forecast")
          ? "; the widest gaps are most likely model inputs to audit"
          : ""
      }.`,
    );
  } else if (pregame.length > 0) {
    sentences.push(
      "Mantua and the reference broadly agree; nothing stands out for deeper research.",
    );
  }
  if (marketsOpen === 0 && pregame.length > 0) {
    sentences.push(
      "No Mantua market is open, so every comparison is against the sportsbook reference and nothing is executable today.",
    );
  }
  const venueSentence = (venue: Venue, requested: boolean, note: string | null): number | null => {
    if (!requested) return null;
    const name = VENUE_LABEL[venue];
    const matched = rows.filter((r) => r[venue] !== undefined && r[venue] !== null).length;
    if (note) {
      sentences.push(`${name} prices were unavailable: ${note}`);
    } else if (matched === 0) {
      sentences.push(`${name} lists none of these games yet.`);
    } else {
      const wideV = pregame.filter((r) => Math.abs(r[venue]?.gapPoints ?? 0) >= 10);
      const liveV = rows.filter((r) => r[venue]?.live).length;
      const liveCompared = rows.filter(
        (r) => r.phase === "live" && r[venue] && r[venue].gapPoints !== null,
      ).length;
      sentences.push(
        `${name} prices matched for ${String(matched)} of ${String(rows.length)} games${
          liveV
            ? ` (${String(liveV)} in play there: ${
                liveCompared
                  ? `${String(liveCompared)} compared live against Mantua's in-play estimate`
                  : "shown, not synchronized with a pregame estimate"
              })`
            : ""
        }; Mantua differs from ${name} by ten points or more on ${String(wideV.length)} pregame ${
          wideV.length === 1 ? "game" : "games"
        } — again research priorities, not edges.`,
      );
    }
    return matched;
  };
  const polyMatched = venueSentence("polymarket", polyRequested, opts.polymarket?.note ?? null);
  const kalshiMatched = venueSentence("kalshi", kalshiRequested, opts.kalshi?.note ?? null);

  const focus =
    top.length > 0
      ? top.map((t) => `${t.matchup} (${t.label.toLowerCase()})`).join("; ")
      : "No pregame matchup clears the research bar today.";
  const couldChange = [
    pregame.some((r) => byId.get(r.providerEventId)?.analysis?.quarterbackFlag)
      ? "quarterback status on at least one injury report"
      : "inactives and late injury news",
    "line movement before kickoff",
    "corrections to injury classifications or stale prices",
  ].join("; ");
  const nextStep =
    top.length > 0
      ? `Research the ${top.filter((t) => t.priority === "High").length ? "High-priority" : "flagged"} matchups first; paper trade only where the thesis survives verification; pass on the rest.${
          marketsOpen === 0
            ? " No Mantua market is open, so paper trading is the only workflow available today."
            : ""
        }`
      : "Monitor for line movement and injury news; nothing calls for a position today.";

  const followUps = [
    ...(top[0] ? [`Analyze ${top[0].matchup} in depth.`] : []),
    "Which injuries could materially change these forecasts?",
    "Which matchups are worth testing with paper trading?",
  ];
  const scored = pregame.some((r) => byId.get(r.providerEventId)?.analysis?.scored === true);
  const notes = [
    ...(polyRequested || kalshiRequested ? PREDICTION_MARKET_NOTES : []),
    "Sportsbook probabilities are vig-removed (proportional normalization) and are a reference, not an executable Mantua price.",
    scored
      ? "Edge = Mantua's model − reference for the favourite, in percentage points, calculated the same way for every game. It is a difference between a model and a price, not expected value."
      : "Gap = Mantua − reference for the favourite, in percentage points. A gap is a research priority, not expected value.",
    "Research priority weighs the gap by the estimate's confidence and data completeness; live and completed games are listed apart and never ranked against pregame lines.",
    "Paper trading is a simulated workflow; a real trade needs an open Mantua market and your explicit confirmation.",
  ];

  return {
    header: {
      title: `${opts.league.toUpperCase()} Slate Intelligence`,
      dateLabel: dateLabel(opts.nowMs),
      dataCheckedAt: new Date(opts.nowMs).toISOString(),
      dataAsOf: opts.dataAsOf,
      counts: {
        scheduled: pregame.length,
        live: liveRows.length,
        completed: finalRows.length,
        postponed: postponed.length,
      },
      mantuaMarketsOpen: marketsOpen,
      gapName: scored ? "edge" : "gap",
      kickoffFilter: kickoffFilterLabel(opts.kickoffAfter ?? null, opts.kickoffBefore ?? null),
      polymarketMatched: polyMatched,
      kalshiMatched,
      polymarketNote: polyRequested ? (opts.polymarket?.note ?? null) : null,
      kalshiNote: kalshiRequested ? (opts.kalshi?.note ?? null) : null,
    },
    bottomLine: sentences.join(" "),
    overview: pregame,
    topMatchups: top,
    otherGames,
    live,
    completed,
    takeaway: { focus, couldChange, nextStep },
    followUps,
    notes,
  };
}
