/**
 * The free sports reads the logged-out analyst shares with the Sports
 * Agent (owner report 2026-10-05: the no-money starter prompts returned
 * nothing useful — the analyst only had the slate and the schedule).
 * Every tool here is read-only and served from the canonical database;
 * the definitions are the agent's own, so both surfaces describe a tool
 * identically.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { db } from "../db/client.ts";
import { forecastModelVersion, toolDefinitions } from "./agent-chat.ts";
import { productionAggregatorDeps } from "./aggregator/production.ts";
import { comparePlatforms } from "./aggregator/tool.ts";
import { coalescedInsert, makeForecastSink } from "./forecast/forecast-sink.ts";
import {
  analyzeMarket,
  getGame,
  getHeadToHead,
  getLiveGameState,
  getPlayByPlay,
  getPlayerInjuryStatus,
  getRecentGames,
  getStandings,
  getTeamStats,
  makeSportsToolsDb,
} from "./sports/agent-sports-tools.ts";
import { scanProbabilityGaps } from "./sports/probability-gaps.ts";
import { scheduleAnalysisFor } from "./schedule/research-dispatch.ts";
import { scanSlateIntelligence } from "./sports/slate-intelligence-scan.ts";
import { predictionMarketPrices } from "./sports/prediction-market-tool.ts";
import { scheduleVenueLeague, scheduleVenuePrices } from "./schedule/venue-prices.ts";
import { researchFurther } from "./sports/research-further.ts";
import { readProductionVenues } from "./sports/venue-fetchers.ts";
import { readProductionWeather } from "./weather/game-weather.ts";
import { readProductionDepthChart } from "./sports/espn-depth.ts";
import { readProductionRoster } from "./sports/espn-roster.ts";
import { productionSeasonRows, productionSeasonToolDeps } from "./season/production.ts";
import { seasonAnalysisTool } from "./season/season-tool.ts";
import { productionForecastCalibration } from "./forecast/calibration-tool-production.ts";

const dbx = makeSportsToolsDb(db);

type Run = (input: Record<string, unknown>) => Promise<unknown>;

const RUNNERS: Partial<Record<string, Run>> = {
  get_game: (i) => getGame(dbx, i),
  get_team_stats: (i) => getTeamStats(dbx, i),
  get_player_injury_status: (i) => getPlayerInjuryStatus(dbx, i, { roster: readProductionRoster }),
  get_recent_games: (i) => getRecentGames(dbx, i),
  get_head_to_head: (i) => getHeadToHead(dbx, i),
  get_standings: (i) => getStandings(dbx, i),
  // Owner report 2026-12-03: "analyze the first quarter" on Ask Mantua got
  // the score and nothing else, because the analyst never had the two reads
  // that hold a game in progress: its plays, drives, score by quarter and
  // team totals.
  get_live_game_state: (i) => getLiveGameState(dbx, i),
  get_play_by_play: (i) => getPlayByPlay(dbx, i),
  // Task 079 (F-1) — the analyst's views are forecasts too, recorded under
  // their own source, one row per side per model version per hour.
  // D-183 — another league's game reads its market price, sportsbook line
  // and stored facts (no model, no forecast row); the NFL's is unchanged.
  mantua_analyze_market: async (i) =>
    (await scheduleAnalysisFor(dbx, i)) ??
    analyzeMarket(dbx, i, new Date(), analystSink("mantua_analyze_market"), {
      venues: readProductionVenues,
      weather: readProductionWeather,
      depthChart: readProductionDepthChart,
      roster: readProductionRoster,
      season: productionSeasonRows,
    }),
  mantua_probability_gaps: (i) =>
    scanProbabilityGaps(dbx, i, new Date(), analystSink("mantua_probability_gaps")),
  mantua_slate_intelligence: (i) =>
    scanSlateIntelligence(dbx, i, new Date(), analystSink("mantua_slate_intelligence"), {
      roster: readProductionRoster,
    }),
  // Task 111 / 112 — no forecast is made here, so no sink.
  mantua_prediction_market_prices: (i) => {
    // Every other league is read from its own venue series (D-183).
    const league = scheduleVenueLeague(i);
    return league
      ? scheduleVenuePrices(db, { ...i, league }, new Date())
      : predictionMarketPrices(dbx, i, new Date());
  },
  // Beta iteration 1 — the same game on Mantua, Polymarket and Kalshi with fees.
  mantua_compare_platforms: (i) => comparePlatforms(productionAggregatorDeps(), i, new Date()),
  // Task 112 — the logged-out analyst has no buyer wallet: free reads only.
  mantua_research_further: (i) =>
    researchFurther(dbx, i, new Date(), {
      sink: analystSink("mantua_research_further"),
      weather: readProductionWeather,
      depthChart: readProductionDepthChart,
      roster: readProductionRoster,
      season: productionSeasonRows,
    }),
  // Task 115 — this season's stored games; no forecast is made, so no sink.
  mantua_season_analysis: (i) => seasonAnalysisTool(productionSeasonToolDeps(), i, new Date()),
  // Task 119 — the scored record the public calibration feed already publishes.
  mantua_forecast_calibration: (i) => productionForecastCalibration(i),
};

function analystSink(toolName: string) {
  return makeForecastSink(
    db,
    {
      userId: null,
      sessionId: null,
      source: "analyst",
      action: "no_trade",
      modelVersion: forecastModelVersion(),
      toolName,
    },
    { insert: coalescedInsert() },
  );
}

export const ANALYST_SPORTS_TOOL_NAMES: readonly string[] = Object.keys(RUNNERS);

/** The agent's definitions of these tools, in the analyst's tool list. */
export function analystSportsTools(): Anthropic.Tool[] {
  return toolDefinitions(ANALYST_SPORTS_TOOL_NAMES);
}

/** Run one of the shared reads; undefined when the name is not one of them. */
export function runAnalystSportsTool(
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> | undefined {
  return RUNNERS[name]?.(input);
}
