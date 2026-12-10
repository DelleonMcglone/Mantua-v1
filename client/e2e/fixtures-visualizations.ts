import type { Locator } from "@playwright/test";
import type {
  MatchupBrief,
  PredictionMarketResult,
} from "../src/features/agent/slate-card-core.ts";

/**
 * Task 116 — scripted tool results for the visualization specs, shaped
 * like the server's. Illustrative values only (the specification's
 * Eagles–Cowboys example); deterministic, no live market is read.
 */
const brief: MatchupBrief = {
  status: "pregame",
  kickoffEastern: "Sun, Dec 13, 4:25 PM ET",
  dataFreshness: "Data checked just now",
  snapshot: {
    moneyline: "Philadelphia Eagles -180, Dallas Cowboys +155",
    spread: "Philadelphia Eagles -3.5",
    total: "unavailable",
    bookProbability: "Philadelphia Eagles 64.0%",
    mantuaProbability: "Philadelphia Eagles 68.0%",
    gapPoints: 4,
    gapName: "edge",
    lineMovement: "The line has moved toward Philadelphia Eagles.",
    mantuaPool: "open",
    venueGaps: { polymarket: null, kalshi: null },
    venueComparison: "none",
  },
  story: "The Eagles are the stronger team by record and by points.",
  keyFactors: {
    quarterbacks: { text: "Both starters are listed.", state: "confirmed" },
    teamStrength: { text: "Eagles 10-3, Cowboys 6-6-1.", state: "confirmed" },
    injuries: { text: "No starters listed out.", state: "confirmed" },
    venueSchedule: { text: "Home game for the Eagles.", state: "confirmed" },
    marketMovement: { text: "Moved toward the Eagles.", state: "confirmed" },
  },
  whyDisagree: { drivers: [], hypotheses: [], calibrationNote: "Not yet calibrated." },
  invalidators: ["A late quarterback change."],
  confidence: {
    forecastCalibration: "interim",
    dataQuality: "complete",
    dataQualityReasons: [],
    marketComparison: "synchronized",
    unresolved: [],
  },
  decision: {
    assessment: "Monitor",
    reason: "A four-point gap against the line.",
    nextStep: "Watch the line.",
    paperTrade: null,
    paperSides: [],
    realTradeAvailable: true,
    researchPlan: [],
  },
};

const record = (wins: number, losses: number, ties: number) => ({
  wins,
  losses,
  ties,
  season: 2026,
  asOf: "2026-12-09T12:00:00.000Z",
});

/** A pregame `mantua_analyze_market` result for the home side. */
export const ANALYSIS = {
  status: "ok",
  side: "home",
  team: "Philadelphia Eagles",
  opponent: "Dallas Cowboys",
  game: { providerEventId: "401", homeTeam: "Philadelphia Eagles", awayTeam: "Dallas Cowboys" },
  production: { source: "model", model: "v_adjustments", version: "1" },
  probabilities: { marketHomeBps: 6400 },
  market: { marketId: "0xabc", impliedProbabilityBps: 6200, state: "OPEN" },
  analysis: { probabilityBps: 6800 },
  brief,
  snapshot: {
    asOf: "2026-12-10T02:00:00.000Z",
    home: {
      name: "Philadelphia Eagles",
      record: record(10, 3, 0),
      differential: { pointsFor: 356, pointsAgainst: 250 },
    },
    away: {
      name: "Dallas Cowboys",
      record: record(6, 6, 1),
      differential: { pointsFor: 287, pointsAgainst: 320 },
    },
    line: {
      observations: 5,
      firstAt: "2026-12-07T15:00:00.000Z",
      latestAt: "2026-12-10T01:00:00.000Z",
      sportsbook: "DraftKings",
      firstHomeBps: 6100,
      latestHomeBps: 6400,
    },
  },
};

const gap = (id: string, outcome: string, gapPoints: number, reference: "book" | "pool") => ({
  providerEventId: id,
  game: `Visitors at ${outcome}`,
  outcome,
  gapPoints,
  reference,
  phase: "pregame",
  mantuaSource: "model",
});

/** A `mantua_probability_gaps` result: the specification's five signed gaps. */
export const GAPS = {
  status: "ok",
  gaps: [
    gap("g1", "Philadelphia Eagles", 6.2, "pool"),
    gap("g2", "Kansas City Chiefs", 3.8, "book"),
    gap("g3", "Detroit Lions", 1.5, "book"),
    gap("g4", "Buffalo Bills", -2.4, "book"),
    gap("g5", "San Francisco 49ers", -5.6, "book"),
  ],
};

/** A `mantua_prediction_market_prices` result: one game, Kalshi without a market. */
export const VENUES: PredictionMarketResult = {
  status: "ok",
  dataCheckedAt: "2026-12-10T02:00:00.000Z",
  league: "nfl",
  windowHours: 168,
  kickoffFilter: null,
  venues: ["polymarket", "kalshi"],
  venueNotes: {},
  matched: 1,
  unmatched: [],
  notes: [],
  games: [
    {
      providerEventId: "401",
      matchup: "Dallas Cowboys at Philadelphia Eagles",
      kickoffUtc: "2026-12-13T21:25:00.000Z",
      kickoffEastern: "Sun, Dec 13, 4:25 PM ET",
      phase: "pregame",
      favorite: "Philadelphia Eagles",
      favoriteSide: "home",
      bookBps: 6400,
      polymarket: {
        bps: 6550,
        spreadBps: 100,
        liquidityUsd: 25_000,
        updatedAt: "2026-12-10T01:55:00.000Z",
        live: false,
        url: "https://polymarket.com/event/example",
        gapVsBookPoints: 1.5,
        comparison: "pregame",
        spreadLine: null,
        totalLine: null,
      },
      kalshi: null,
      venueGapPoints: null,
      venueComparison: "single",
    },
  ],
};

/** A `get_market_history` result: three captures across more than a day. */
export const HISTORY = {
  status: "ok",
  marketId: "0xabc",
  points: [
    { capturedAt: "2026-12-08T20:00:00.000Z", impliedProbability: 0.58, source: "pool" },
    { capturedAt: "2026-12-09T22:00:00.000Z", impliedProbability: 0.61, source: "pool" },
    { capturedAt: "2026-12-10T01:00:00.000Z", impliedProbability: 0.62, source: "pool" },
  ],
};

type Frame = Record<string, unknown>;
const read = (id: string, tool: string, data: unknown): Frame[] => [
  { type: "tool_start", id, tool, args: {} },
  { type: "tool_result", id, tool, ok: true, data },
];

/** One research turn: every P0 chart, a malformed read and a failed one. */
export const RESEARCH_FRAMES: Frame[] = [
  { type: "text", delta: "Reading the matchup. " },
  ...read("v1", "mantua_analyze_market", ANALYSIS),
  { type: "text", delta: "The Eagles are priced as the favourite by every source. " },
  // The shape older fixtures send: no chart, and nothing breaks.
  ...read("v2", "get_team_stats", { record: "7-3" }),
  ...read("v3", "mantua_probability_gaps", GAPS),
  ...read("v4", "mantua_prediction_market_prices", VENUES),
  ...read("v5", "get_market_history", HISTORY),
  { type: "tool_start", id: "v6", tool: "get_head_to_head", args: {} },
  { type: "tool_result", id: "v6", tool: "get_head_to_head", ok: false, error: "timeout" },
  { type: "text", delta: "The widest gap on the slate is the Eagles, against the Mantua market." },
  { type: "done" },
];

/** The same stream as an SSE body. */
export const sseBody = (frames: readonly Frame[]): string =>
  frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("");

/**
 * Whether the first match of each locator comes before the next one's in
 * the page. Read in one step from the document's own order: the chat
 * smooth-scrolls while a reply streams, so positions measured one after
 * another come from different moments (the CI failure of 2026-12-10).
 */
export async function inReadingOrder(...locators: Locator[]): Promise<boolean> {
  const [first, ...rest] = await Promise.all(locators.map((l) => l.first().elementHandle()));
  return first.evaluate(
    (start, others) =>
      [start, ...others].every(
        (el, i, all) =>
          i === all.length - 1 ||
          (el.compareDocumentPosition(all[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      ),
    rest,
  );
}
