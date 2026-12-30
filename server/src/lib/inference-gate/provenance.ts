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
/** The operator's slate and paper book: nflverse's schedule, the consensus, Polymarket's books. */
const CLEARED_SLATE = [NFLVERSE, ODDS, POLY] as const;
/** Portfolio risk: the above, with the consensus the outcome probabilities come from. */
const PORTFOLIO_RISK = [ESPN, SR, NFLVERSE, ODDS, POLY] as const;
const OWN = [] as const;

export const SURFACES = ["sports_agent", "home_chat", "assistant", "research", "support"] as const;
export type Surface = (typeof SURFACES)[number];

/** The source files whose tools each surface offers (for the completeness test). */
export const SURFACE_FILES: Readonly<Record<Surface, readonly string[]>> = {
  sports_agent: ["lib/agent-chat.ts", "lib/sports-agent"],
  home_chat: ["lib/research-chat.ts", "lib/home-chat"],
  // market-intel declares its comparison tool the assistant's way; it is in no allowlist.
  // compare_game uses the same engine.
  assistant: ["lib/assistant", "lib/market-intel"],
  research: ["lib/research/agent/tools.ts"],
  support: ["lib/support/support-tools.ts"],
};

export const TOOL_SOURCES: Readonly<Record<string, readonly string[]>> = {
  // ── Every assistant: NFL reads that touch cleared sources alone (lib/cleared/nfl-read.ts) ──
  nfl_research: [NFLVERSE, ODDS, POLY, NWS],
  nfl_week: [NFLVERSE, ODDS, POLY],
  nfl_table: [NFLVERSE],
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
  mantua_get_policy: OWN,
  mantua_preview_action: OWN,
  // The user's own trades and holdings, but told with the schedule's teams and
  // times, the market's price, or how a game came out: a view gives the rest (D-204).
  mantua_execute_basket: MARKET,
  mantua_execute_combo: MARKET,
  mantua_execute_trade: MARKET,
  mantua_get_performance: MARKET,
  mantua_get_portfolio: MARKET,
  mantua_get_position: MARKET,
  mantua_sell_position: MARKET,

  // ── Home chat (lib/research-chat.ts) ──────────────────────────────────
  get_featured_matchup: [ESPN, ODDS],
  get_league_injuries: [ESPN],
  get_league_schedule: [ESPN],
  get_league_standings: [ESPN],
  get_nfl_schedule: [ESPN, SR],
  get_today_across_leagues: [ESPN],
  // The team is found in Mantua's own list and the day is the user's: no schedule is read.
  get_stadium_weather: [NWS],

  // ── Analytics assistant (lib/assistant) ───────────────────────────────
  // Its schedule is `canonical_games`, which only nflverse's file writes, and its
  // payouts are the venue's own: ESPN, Sportradar and Kalshi reach none of the
  // tools listed without them (traced table by table 2026-12-29, D-204).
  find_contract: CLEARED_SLATE,
  list_games: [NFLVERSE],
  game_market: [NFLVERSE, POLY],
  // POLY covers its venue rows too (B1), which check their rights themselves.
  compare_game: CLEARED_SLATE,
  // Its reference is the consensus; the tool checks each row's rights itself.
  compare_venue_prices: CLEARED_SLATE,
  // A finding or a loss limit could reach these two only once a signal is approved
  // or sizing is switched on: `provenance.test.ts` fails when either happens.
  assess_contract: CLEARED_SLATE,
  slate_opportunities: CLEARED_SLATE,
  expected_value: CLEARED_SLATE,
  costs: [NFLVERSE, POLY],
  liquidity: CLEARED_SLATE,
  size_position: CLEARED_SLATE,
  scenarios: CLEARED_SLATE,
  thesis: [ESPN, SR, NFLVERSE, ODDS, POLY],
  // Whether the market moved is read from the venue's books, or the line.
  research_findings: [ESPN, SR, NFLVERSE, ODDS, POLY],
  events: [ESPN, SR, NFLVERSE, ODDS, POLY],
  portfolio: [NFLVERSE, POLY],
  pnl: [NFLVERSE, POLY],
  exposure: CLEARED_SLATE,
  attribution: CLEARED_SLATE,
  // Its loss limits count a finished game from the ESPN or Sportradar final (`pnl/result-read.ts`).
  risk_status: [ESPN, SR, NFLVERSE, ODDS, POLY],
  // An order can be refused by a loss limit, so its state can tell one (see risk_status).
  paper_orders: [ESPN, SR, NFLVERSE, POLY],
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
  // Plan B3: a run fills against the venue's book. Its log keeps no loss-limit refusal.
  routing_rehearsal: CLEARED_SLATE,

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
