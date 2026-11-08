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
import { phaseOf, type GamePhase } from "./kickoff-context.ts";

export type ResearchPriority = "High" | "Medium" | "Low";
export type SlateAssessment = "Research further" | "Audit forecast" | "Monitor" | "Pass";
export type DataQuality = "complete" | "partial" | "unverified";

/** The slice of an analyzeMarket result the slate reads (home side). */
export interface SlateAnalysis {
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
}

export interface TopMatchup extends SlateRow {
  label: string;
  marketLine: string;
  mantuaLine: string;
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

export interface SlateIntelligence {
  header: {
    title: string;
    dateLabel: string;
    dataCheckedAt: string;
    dataAsOf: string | null;
    counts: { scheduled: number; live: number; completed: number; postponed: number };
    mantuaMarketsOpen: number;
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
  const inputs = a["inputs"] as
    | {
        team: { record: unknown; injuries: { position: string | null }[] };
        opponent: { record: unknown; injuries: { position: string | null }[] };
      }
    | undefined;
  const injuries = [...(inputs?.team.injuries ?? []), ...(inputs?.opponent.injuries ?? [])];
  return {
    mantuaHomeBps: flip(analysis.probabilityBps) as number,
    bookHomeBps: flip(book?.impliedProbabilityBps ?? null),
    poolHomeBps: flip(market?.impliedProbabilityBps ?? null),
    poolAgeSeconds: market?.priceAgeSeconds ?? null,
    marketOpen: market !== null && market.state === "OPEN",
    liquidityUsdc: market?.liquidityUsdc ?? null,
    confidence: analysis.confidence,
    evidence: analysis.evidence,
    riskFactors: analysis.riskFactors,
    recordsKnown: Boolean(inputs?.team.record) && Boolean(inputs?.opponent.record),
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
  };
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

export function buildSlateIntelligence(
  games: readonly SlateGameInput[],
  opts: { league: string; nowMs: number; dataAsOf: string | null },
): SlateIntelligence {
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
    "Live game — in-play model probabilities are not compared with a pregame book line; a live comparison needs synchronized live prices.";
  const live: LiveRow[] = liveRows.map((r) => {
    const e = byId.get(r.providerEventId)?.event;
    return {
      providerEventId: r.providerEventId,
      matchup: r.matchup,
      score: e ? scoreLine(e) : "score unavailable",
      status: "live",
      note: liveNote,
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
  const notes = [
    "Sportsbook probabilities are vig-removed (proportional normalization) and are a reference, not an executable Mantua price.",
    "Gap = Mantua − reference for the favourite, in percentage points. A gap is a research priority, not expected value.",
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
