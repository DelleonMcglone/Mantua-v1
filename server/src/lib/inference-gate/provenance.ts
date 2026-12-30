/**
 * Provenance for the outbound inference gate (D-191, E-1): which outside
 * sources each tool's result is read or derived from.
 *
 * Every tool of every surface that talks to a model provider is listed.
 * `gate.test.ts` reads the surfaces' source files and fails when a
 * tool is missing here, so a new tool cannot ship unclassified. A tool the
 * gate does not know is treated as unverified and withheld.
 *
 * `[]` means the result holds Mantua's own records only (wallets, policy,
 * positions, jobs, help text). Team and market names inside those records
 * come from the schedule feed; whether a bare name counts as source
 * content is an open question in the activation checklist.
 *
 * Source ids are `lib/data-sources/registry.ts` ids. The lists are
 * deliberately wide: a tool that may carry a source's data is listed with
 * it, because the gate is default deny.
 */

const ESPN = "espn-site-api";
const SR = "sportradar-nfl";
const NFLVERSE = "nflverse";
const ODDS = "the-odds-api";
const POLY = "polymarket-intl";
const KALSHI = "kalshi";
const NWS = "nws";

/** Stored games, injuries and stats: ESPN, Sportradar ids and nflverse history. */
const SPORTS = [ESPN, SR, NFLVERSE] as const;
/** Game analysis: the above, the sportsbook line and the forecast weather. */
const ANALYSIS = [ESPN, SR, NFLVERSE, ODDS, NWS] as const;
/** Outside venue prices beside Mantua's. */
const VENUES = [ESPN, ODDS, POLY, KALSHI] as const;
/** Mantua markets: built on the ESPN schedule, priced against the line. */
const MARKET = [ESPN, ODDS] as const;
/** Operator portfolio views valued from stored Polymarket books. */
const VENUE_BOOKS = [ESPN, POLY] as const;
/** Portfolio risk: the above, with the consensus the outcome probabilities come from. */
const PORTFOLIO_RISK = [ESPN, SR, NFLVERSE, ODDS, POLY] as const;
const OWN = [] as const;

export const SURFACES = ["sports_agent", "home_chat", "assistant", "research", "support"] as const;
export type Surface = (typeof SURFACES)[number];

/** The source files whose tools each surface offers (for the completeness test). */
export const SURFACE_FILES: Readonly<Record<Surface, readonly string[]>> = {
  sports_agent: ["lib/agent-chat.ts"],
  home_chat: ["lib/research-chat.ts", "lib/home-chat"],
  // market-intel declares its comparison tool the assistant's way; it is in no allowlist.
  // compare_game uses the same engine.
  assistant: ["lib/assistant", "lib/market-intel"],
  research: ["lib/research/agent/tools.ts"],
  support: ["lib/support/support-tools.ts"],
};

export const TOOL_SOURCES: Readonly<Record<string, readonly string[]>> = {
  // ── Sports Agent (lib/agent-chat.ts) ──────────────────────────────────
  get_game: SPORTS,
  get_head_to_head: SPORTS,
  get_live_game_state: SPORTS,
  get_play_by_play: SPORTS,
  get_player_injury_status: SPORTS,
  get_player_stats: SPORTS,
  get_recent_games: SPORTS,
  get_sports_slate: [ESPN, SR, ODDS],
  get_standings: SPORTS,
  get_team_stats: SPORTS,
  get_market_history: MARKET,
  get_market_liquidity: MARKET,
  get_market_price: MARKET,
  get_market_volume: MARKET,
  mantua_analyze_market: ANALYSIS,
  mantua_build_combo: MARKET,
  mantua_compare_markets: MARKET,
  mantua_compare_platforms: VENUES,
  mantua_daily_brief: ANALYSIS,
  mantua_forecast_calibration: ANALYSIS,
  mantua_get_market: MARKET,
  mantua_prediction_market_prices: VENUES,
  mantua_probability_gaps: VENUES,
  mantua_research_further: ANALYSIS,
  mantua_search_markets: MARKET,
  mantua_season_analysis: ANALYSIS,
  mantua_simulate_basket: MARKET,
  mantua_simulate_trade: MARKET,
  mantua_size_position: MARKET,
  mantua_slate_intelligence: ANALYSIS,
  mantua_social_posts: ["x-api", "reddit-api"],
  // Paper trades can be priced from Polymarket or Kalshi (D-182).
  mantua_paper_trade: VENUES,
  mantua_get_paper_portfolio: VENUES,
  // Mantua's own records.
  create_job: OWN,
  fund_job: OWN,
  get_job_status: OWN,
  settle_job: OWN,
  get_portfolio: OWN,
  get_user_wallet: OWN,
  manage_wallet: OWN,
  send: OWN,
  mantua_arm_exit: OWN,
  mantua_list_exits: OWN,
  mantua_execute_basket: OWN,
  mantua_execute_combo: OWN,
  mantua_execute_trade: OWN,
  mantua_get_performance: OWN,
  mantua_get_policy: OWN,
  mantua_get_portfolio: OWN,
  mantua_get_position: OWN,
  mantua_preview_action: OWN,
  mantua_sell_position: OWN,

  // ── Home chat (lib/research-chat.ts) ──────────────────────────────────
  get_featured_matchup: [ESPN, ODDS],
  get_league_schedule: [ESPN],
  get_league_standings: [ESPN],
  get_nfl_schedule: [ESPN, SR],
  get_today_across_leagues: [ESPN],
  // The team is found in Mantua's own list and the day is the user's: no schedule is read.
  get_stadium_weather: [NWS],

  // ── Analytics assistant (lib/assistant) ───────────────────────────────
  // Finds the user's game and contract; its view holds stand-ins only (B4).
  find_contract: [ESPN, NFLVERSE, POLY],
  list_games: [ESPN, NFLVERSE, POLY],
  game_market: [ESPN, NFLVERSE, POLY],
  // POLY covers its venue rows too (B1), which check their rights themselves.
  compare_game: [ESPN, SR, NFLVERSE, ODDS, POLY],
  // A reference row can name any registry source; the tool checks each one's rights itself.
  compare_venue_prices: VENUES,
  assess_contract: [ESPN, SR, NFLVERSE, ODDS, POLY],
  expected_value: [ESPN, SR, NFLVERSE, ODDS, POLY],
  slate_opportunities: [ESPN, SR, NFLVERSE, ODDS, POLY],
  costs: VENUE_BOOKS,
  liquidity: [ESPN, NFLVERSE, ODDS, POLY],
  size_position: [ESPN, SR, NFLVERSE, ODDS, POLY],
  scenarios: [ESPN, SR, NFLVERSE, ODDS, POLY],
  thesis: [ESPN, SR, NFLVERSE, ODDS, POLY],
  // Whether the market moved is read from the venue's books, or the line.
  research_findings: [ESPN, SR, NFLVERSE, ODDS, POLY],
  events: [ESPN, SR, NFLVERSE, ODDS, POLY],
  portfolio: VENUE_BOOKS,
  pnl: VENUE_BOOKS,
  exposure: [ESPN, NFLVERSE, ODDS, POLY],
  attribution: [ESPN, NFLVERSE, ODDS, POLY],
  // Its equity, losses and drawdown are marked from the venue's books, like pnl and exposure.
  risk_status: [ESPN, NFLVERSE, ODDS, POLY],
  paper_orders: VENUE_BOOKS,
  create_preview: [ESPN, SR, NFLVERSE, ODDS, POLY],
  // Only the preview's own id, its link and a fixed sentence: no figure of the preview.
  start_paper_order: OWN,
  // A step returns another tool's result (findings, comparison, call, …), and the
  // timeline the other two read back holds its summary, the consensus included.
  decisions: [ESPN, SR, NFLVERSE, ODDS, POLY],
  decision_step: [ESPN, SR, NFLVERSE, ODDS, POLY],
  open_decision: [ESPN, SR, NFLVERSE, ODDS, POLY],
  // Plan B2: the schedule, the market consensus and the venue's books behind the paper holdings.
  portfolio_change: PORTFOLIO_RISK,
  portfolio_joint_risk: PORTFOLIO_RISK,
  // Plan B3: a run fills against the venue's book, and its refusals quote the paper portfolio's limits.
  routing_rehearsal: PORTFOLIO_RISK,

  // ── Research agents (lib/research/agent/tools.ts) ─────────────────────
  list_source_records: SPORTS,
  get_existing_findings: SPORTS,
  get_mantua_game: [ESPN, SR],
  get_mantua_injury_inputs: [ESPN, SR],
  get_mantua_market: MARKET,

  // ── Support (lib/support/support-tools.ts) ────────────────────────────
  escalate_to_human: OWN,
  get_account_context: OWN,
  get_platform_status: OWN,
  search_help: OWN,
  troubleshoot: OWN,
};

/** The sources a tool's result carries; null when the tool is not classified. */
export const sourcesOfTool = (tool: string): readonly string[] | null =>
  Object.hasOwn(TOOL_SOURCES, tool) ? (TOOL_SOURCES[tool] ?? null) : null;
