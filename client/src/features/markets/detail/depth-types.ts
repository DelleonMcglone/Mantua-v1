/**
 * Phase 11 wire shapes for the market page's deeper layer. Mirrors
 * server/src/lib/sports/market-depth-read.ts (`GET /api/markets/depth`),
 * routes/market-analysis.ts (`GET /api/markets/analysis`), and
 * lib/sports/market-history.ts (`GET /api/markets/history`).
 */
export interface DepthLevel {
  side: "buy" | "sell";
  priceBps: number;
  usdc: number;
  contracts: number;
}

export interface DepthCurve {
  liquidityUsdc: number;
  priceBps: number;
  levels: DepthLevel[];
}

export interface LiveGame {
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  period: number | null;
  clock: string | null;
  possession: string | null;
  lastPlay: string | null;
  asOf: number | null;
}

export interface DepthMetrics {
  priceBps: number | null;
  source: string | null;
  capturedAt: number | null;
  change24hBps: number | null;
  volume: { totalUsdc: number; usdc24h: number; buyCount: number; sellCount: number };
  activity: {
    fillCount: number;
    fillCount24h: number;
    uniqueTraders: number;
    lastTradeAt: number | null;
  };
  openInterest: { contractsOpen: number; positions: number; supply: number | null };
  timing: {
    startsAt: number;
    secondsToKickoff: number;
    frozenAt: number | null;
    resolvedAt: number | null;
  };
}

export type AnnotationKind = "kickoff" | "period" | "frozen" | "resolved" | "injury";

export interface ChartAnnotation {
  t: number;
  kind: AnnotationKind;
  label: string;
}

export interface MarketDepthRead {
  hasMarkets: boolean;
  game: LiveGame;
  metrics: DepthMetrics | null;
  depth: DepthCurve | null;
  annotations: ChartAnnotation[];
  computedAt: number;
}

export interface EvidenceItem {
  factor: string;
  detail: string;
  effectBps: number;
}

export interface SportsAnalysis {
  probabilityBps: number;
  method: string;
  evidence: EvidenceItem[];
  riskFactors: string[];
  discrepancyBps: number | null;
  confidence: "low" | "medium" | "high";
  suggestedAction: {
    kind: "consider_buy_yes" | "consider_fade" | "hold" | "no_market_price";
    rationale: string;
  };
  disclaimers: string[];
}

export interface AnalysisRead {
  status: string;
  kind?: undefined;
  side: "home" | "away";
  team: string;
  opponent: string;
  market: { impliedProbabilityBps: number | null; liquidityUsdc: number | null } | null;
  analysis: SportsAnalysis;
  /** Beta iteration 5 — the Mantua score for this side, while it is on. */
  score?: AnalysisScore;
}

/**
 * D-183 — the Research read for a game outside the NFL: no Mantua model
 * covers it, so there is no probability of Mantua's. The side's market
 * price, the sportsbook line and the stored facts, as sentences.
 */
export interface ScheduleResearchRead {
  status: string;
  kind: "schedule";
  side: "home" | "away" | "draw";
  team: string;
  opponent: string;
  market: {
    impliedProbabilityBps: number | null;
    liquidityUsdc: number | null;
    ageSeconds: number | null;
  } | null;
  book: { probabilityBps: number; name: string | null } | null;
  facts: string[];
  /** The forecast over the game's hours, indoors, or why there is none;
   *  null or absent when the weather was not read. */
  weather?: {
    status: "forecast" | "indoors" | "not_available";
    text: string;
    source: string | null;
  } | null;
  note: string;
}

export type ResearchRead = AnalysisRead | ScheduleResearchRead;

export type AnalysisScore =
  | {
      status: "ok";
      probabilityBps: number;
      marketBps: number | null;
      edgePoints: number | null;
      marketSource: string | null;
      note: string;
    }
  | { status: "unavailable"; reason: string };

export interface HistoryTeam {
  key: string | null;
  name: string;
  abbreviation: string | null;
}

export interface HistoryRow {
  league: string;
  providerEventId: string;
  home: HistoryTeam;
  away: HistoryTeam;
  startsAt: number;
  homeScore: number | null;
  awayScore: number | null;
  state: string;
  resolvedAt: number | null;
  /** 2 is the Draw of a soccer game (D-183). */
  outcome: { winningOutcomeIndex: 0 | 1 | 2 | null; method: string | null; label: string };
  settlementPriceBps: number | null;
  /** A game with a Draw market: it reads "Home v Away". */
  threeWay?: boolean;
  path: { t: number; priceBps: number }[];
}

export interface HistoryResponse {
  rows: HistoryRow[];
  fetchedAt: number;
}
