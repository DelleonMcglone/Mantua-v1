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
  production: {
    source: "model",
    model: "v_adjustments",
    version: "1",
    statement: "Mantua's model (v_adjustments) for NFL win probability.",
  },
  probabilities: { marketHomeBps: 6400 },
  market: { marketId: "0xabc", impliedProbabilityBps: 6200, state: "OPEN", priceAgeSeconds: 30 },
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

export type Frame = Record<string, unknown>;
/** One successful tool read: its start and its result. */
export const read = (id: string, tool: string, data: unknown): Frame[] => [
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

// ── Task 118 — P1 fixtures ───────────────────────────────────────────────

const liveGame = {
  providerEventId: "501",
  homeTeam: "Seattle Seahawks",
  awayTeam: "Dallas Cowboys",
  status: "in_progress",
  homeScore: 21,
  awayScore: 10,
};
const boxScore = {
  covers: "the whole game up to asOf, not a single quarter",
  asOf: "2026-12-10T02:41:00.000Z",
  home: { team: "Seattle Seahawks", totalYards: "312", firstDowns: "18", turnovers: "0" },
  away: { team: "Dallas Cowboys", totalYards: "201", firstDowns: "11", turnovers: "3" },
};

/** A `get_live_game_state` result: third quarter, Seattle ahead. */
export const LIVE_STATE = {
  status: "ok",
  game: liveGame,
  score: { home: 21, away: 10 },
  period: 3,
  clock: "7:01",
  possession: "nfl:SEA",
  scoreAsOf: "2026-12-10T02:42:10.000Z",
  teamTotals: boxScore,
};

/** A `get_play_by_play` result for the same game. */
export const PLAY_BY_PLAY = {
  status: "ok",
  game: liveGame,
  scoreAsOf: "2026-12-10T02:42:10.000Z",
  quarters: [
    { period: 1, pointsInPeriod: { home: 7, away: 3 }, inProgress: false },
    { period: 2, pointsInPeriod: { home: 7, away: 7 }, inProgress: false },
    { period: 3, pointsInPeriod: { home: 7, away: 0 }, inProgress: true },
  ],
  teamTotals: boxScore,
  plays: [],
};

/** A live turn: the scoreboard, then points by quarter, then an analysis for the calculator. */
export const LIVE_FRAMES: Frame[] = [
  { type: "text", delta: "Seattle leads in the third. " },
  ...read("l1", "get_live_game_state", LIVE_STATE),
  ...read("l2", "get_play_by_play", PLAY_BY_PLAY),
  ...read("l3", "mantua_analyze_market", ANALYSIS),
  { type: "text", delta: "Dallas has turned it over three times." },
  { type: "done" },
];

const position = (marketId: string, eventId: string, label: string, valueUsd: number | null) => ({
  marketId,
  providerEventId: eventId,
  league: "nfl",
  label,
  side: "yes",
  state: "OPEN",
  startsAt: "2026-12-13T21:25:00.000Z",
  tokens: 50,
  impliedProbBps: valueUsd === null ? null : 6000,
  valueUsd,
  entryPriceBps: 5500,
  pnlUsd: valueUsd === null ? null : 2.5,
  exit: null,
});

/** A `mantua_get_portfolio` result: three real positions, one unpriced. */
export const PORTFOLIO = {
  address: "0x0eea000000000000000000000000000000009c03",
  balances: [{ symbol: "USDC", balance: "120", usdValue: 120 }],
  marketPositions: [
    position("0xa", "401", "Philadelphia Eagles to win", 30),
    position("0xb", "402", "Kansas City Chiefs to win", 10),
    position("0xc", "403", "Detroit Lions to win", null),
  ],
  marketTotals: { count: 3, valueUsd: 40, pnlUsd: 5, unpriced: 1 },
  recentTransactions: [],
};

/** A `mantua_get_paper_portfolio` result: one open simulated position, one settled. */
export const PAPER_PORTFOLIO = {
  portfolio: { startingUsdc: 100, cashUsdc: 75, snapshotSource: "wallet" },
  analytics: {
    equityUsdc: 101,
    realizedPnlUsdc: 0,
    unrealizedPnlUsdc: 1,
    totalPnlUsdc: 1,
    returnPct: 1,
    openPositions: 1,
    wins: 0,
    losses: 0,
    voided: 0,
    winRate: null,
    maxDrawdownUsdc: 0,
  },
  positions: [
    {
      id: "p1",
      providerEventId: "401",
      outcomeLabel: "Buffalo Bills to win",
      status: "open",
      contracts: 40,
      costUsdc: 25,
      markValueUsdc: 26,
      unrealizedPnlUsdc: 1,
      realizedPnlUsdc: 0,
      won: null,
    },
    {
      id: "p2",
      providerEventId: "399",
      outcomeLabel: "Miami Dolphins to win",
      status: "lost",
      contracts: 0,
      costUsdc: 0,
      markValueUsdc: null,
      unrealizedPnlUsdc: null,
      realizedPnlUsdc: -10,
      won: false,
    },
  ],
  fills: [],
};

/** A portfolio turn in the Agent chat: real positions, then the paper portfolio. */
export const PORTFOLIO_FRAMES: Frame[] = [
  { type: "session", sessionId: "s1" },
  ...read("p1", "mantua_get_portfolio", PORTFOLIO),
  ...read("p2", "mantua_get_paper_portfolio", PAPER_PORTFOLIO),
  { type: "text", delta: "Most of the real money is on the Eagles." },
  { type: "done" },
];

// ── Task 119 — P1, part 2 ────────────────────────────────────────────────
