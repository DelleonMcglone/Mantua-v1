/**
 * Source pills — the inline "provider · category" chips a research turn
 * shows for each data read (the Coinbase for Agents pattern, owner
 * 2026-10-03). Pure: which tools are sources and what each pill says.
 */
export interface SourcePill {
  provider: string;
  category: string;
}

/** Mantua's own reads: free, from the canonical database. */
const MANTUA_SOURCES: Record<string, string> = {
  get_sports_slate: "schedule",
  mantua_search_markets: "markets",
  mantua_get_market: "market",
  mantua_analyze_market: "analysis",
  mantua_probability_gaps: "probability gaps",
  mantua_slate_intelligence: "slate intelligence",
  mantua_research_further: "research dossier",
  mantua_compare_markets: "summary",
  // Tasks 115 and 119 — this season's games and Mantua's own forecast record.
  mantua_season_analysis: "season analysis",
  mantua_forecast_calibration: "forecast record",
  get_game: "schedule",
  get_live_game_state: "live game",
  get_team_stats: "team stats",
  get_player_stats: "player stats",
  get_player_injury_status: "injuries",
  get_recent_games: "recent form",
  get_head_to_head: "head to head",
  get_standings: "standings",
  get_play_by_play: "play by play",
  get_stadium_weather: "weather",
  get_market_price: "price",
  get_market_history: "price history",
  get_market_volume: "volume",
  get_market_liquidity: "liquidity",
  get_nfl_schedule: "schedule",
  get_league_schedule: "schedule",
  get_league_standings: "standings",
  get_league_injuries: "injuries",
  get_today_across_leagues: "today's games",
  get_featured_matchup: "featured matchup",
  nfl_research: "NFL research",
  nfl_week: "NFL week",
  nfl_table: "NFL standings",
  // The logged-out analyst's reads.
  get_market_data: "market data",
  get_signals: "signals",
  protocol_lookup: "protocol data",
};

/** Task 111 — free external reads, labelled by their provider. */
const EXTERNAL_SOURCES: Record<string, SourcePill> = {
  mantua_prediction_market_prices: { provider: "Polymarket · Kalshi", category: "prices" },
  mantua_compare_platforms: {
    provider: "Mantua · Polymarket · Kalshi",
    category: "prices and fees",
  },
  mantua_social_posts: { provider: "X · Reddit", category: "posts" },
};

export function isSourceTool(tool: string): boolean {
  return tool in MANTUA_SOURCES || tool in EXTERNAL_SOURCES;
}

/** The pill for a step; null when the tool is not a data source. */
export function pillFor(tool: string): SourcePill | null {
  if (tool in MANTUA_SOURCES)
    return { provider: "Mantua", category: MANTUA_SOURCES[tool] ?? "data" };
  if (tool in EXTERNAL_SOURCES) return EXTERNAL_SOURCES[tool];
  return null;
}
