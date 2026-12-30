/**
 * Which adapter reads which chat tool, and the one way in: a result
 * becomes a card, "covered" when its chart already shows every figure, or
 * null when it cannot be read. An adapter that throws is a result that
 * cannot be read. The four tools the Sports Agent has cards for are drawn
 * by those cards (AgentCards.tsx); only their other statuses come here.
 * Pure.
 */
import { rec } from "../../visualizations/guards.ts";
import type { FactAdapter, FactCard, FactContext } from "./fact-card.ts";
import {
  agentPolicy,
  armedExit,
  exitList,
  jobCreated,
  jobFunded,
  jobSettled,
  jobStatus,
  positionSize,
  walletRefusal,
} from "./facts-account.ts";
import {
  forecastRecord,
  platforms,
  probabilityGaps,
  scheduleResearch,
  seasonAnalysis,
} from "./facts-analysis.ts";
import { comboPlaced, comboPreview } from "./facts-combo.ts";
import { liveState, playByPlay, stadiumWeather } from "./facts-game.ts";
import {
  comparedMarkets,
  marketDepth,
  marketOverview,
  marketPrice,
  marketSearch,
  marketVolume,
  priceHistory,
  socialPosts,
} from "./facts-markets.ts";
import { nflResearch, nflTable, nflWeek } from "./facts-nfl.ts";
import { positions } from "./facts-positions.ts";
import {
  featuredMatchup,
  leagueSchedule,
  nflSchedule,
  oneGame,
  recentGames,
  sportsSlate,
  todayAcrossLeagues,
} from "./facts-schedule.ts";
import { statusCard } from "./facts-status.ts";
import {
  headToHead,
  injuryStatus,
  leagueStandings,
  nflStandings,
  playerStats,
  teamStats,
} from "./facts-teams.ts";

interface FactReader {
  /** The title of a result that found nothing. */
  title: string;
  read: FactAdapter;
  /** The tool's own statuses are findings too: its adapter words them. */
  wordsStatus?: true;
}

const FACTS: Readonly<Partial<Record<string, FactReader>>> = {
  get_sports_slate: { title: "Games and market prices", read: sportsSlate },
  get_nfl_schedule: { title: "NFL schedule", read: nflSchedule },
  get_league_schedule: { title: "Schedule", read: leagueSchedule },
  get_league_standings: { title: "Standings", read: leagueStandings },
  get_league_injuries: { title: "Injuries", read: injuryStatus },
  get_featured_matchup: { title: "Featured matchup", read: featuredMatchup },
  get_today_across_leagues: { title: "Today's games by league", read: todayAcrossLeagues },
  get_game: { title: "Game", read: oneGame },
  get_team_stats: { title: "Team record", read: teamStats },
  get_player_injury_status: { title: "Injuries", read: injuryStatus },
  get_recent_games: { title: "Latest results", read: recentGames },
  get_head_to_head: { title: "Past meetings", read: headToHead },
  get_standings: { title: "Standings", read: nflStandings },
  get_live_game_state: { title: "Live game", read: liveState },
  get_play_by_play: { title: "Plays", read: playByPlay },
  get_stadium_weather: { title: "Weather", read: stadiumWeather },
  mantua_season_analysis: { title: "Season", read: seasonAnalysis },
  mantua_compare_platforms: { title: "Prices and costs by platform", read: platforms },
  mantua_probability_gaps: { title: "Mantua's estimate against the price", read: probabilityGaps },
  mantua_forecast_calibration: { title: "Mantua's forecast record", read: forecastRecord },
  // Off the NFL only; the NFL's analysis is the Sports Agent's card.
  mantua_analyze_market: { title: "Game analysis", read: scheduleResearch },
  mantua_slate_intelligence: { title: "Slate", read: () => null },
  mantua_prediction_market_prices: { title: "Prediction markets", read: () => null },
  mantua_research_further: { title: "Research", read: () => null },
  // The NFL reads both chats share.
  nfl_research: { title: "NFL research", read: nflResearch, wordsStatus: true },
  nfl_week: { title: "NFL week", read: nflWeek, wordsStatus: true },
  nfl_table: { title: "NFL standings", read: nflTable, wordsStatus: true },
  mantua_simulate_trade: { title: "Trade preview", read: () => null },
  mantua_paper_trade: { title: "Paper trade", read: () => null },
  mantua_get_paper_portfolio: { title: "Paper portfolio", read: () => null },
  mantua_preview_action: { title: "Preview", read: () => null },
  mantua_execute_trade: { title: "Trade", read: () => null },
  mantua_sell_position: { title: "Trade", read: () => null },
  mantua_simulate_basket: { title: "Order preview", read: () => null },
  mantua_execute_basket: { title: "Orders", read: () => null },
  mantua_daily_brief: { title: "Daily brief", read: () => null },
  mantua_get_performance: { title: "Track record", read: () => null },
  mantua_get_portfolio: { title: "Agent portfolio", read: () => null },
  get_portfolio: { title: "Agent wallet", read: () => null },
  get_user_wallet: { title: "Your wallet", read: () => null },
  send: { title: "Transfer", read: () => null },
  // The Sports Agent's own tools. Those with a card of their own come here
  // only for a result that card does not draw.
  get_player_stats: { title: "Player", read: playerStats },
  mantua_search_markets: { title: "Markets", read: marketSearch },
  mantua_get_market: { title: "Market", read: marketOverview },
  get_market_price: { title: "Market price", read: marketPrice, wordsStatus: true },
  get_market_history: { title: "Price history", read: priceHistory },
  get_market_volume: { title: "Volume", read: marketVolume },
  get_market_liquidity: { title: "Liquidity", read: marketDepth },
  mantua_compare_markets: { title: "Markets compared", read: comparedMarkets },
  mantua_social_posts: { title: "Posts on X and Reddit", read: socialPosts },
  mantua_get_position: { title: "Your position", read: positions },
  mantua_size_position: { title: "Position size", read: positionSize },
  mantua_build_combo: { title: "Combo", read: comboPreview },
  mantua_execute_combo: { title: "Combo", read: comboPlaced },
  mantua_arm_exit: { title: "Exit", read: armedExit, wordsStatus: true },
  mantua_list_exits: { title: "Your exits", read: exitList },
  mantua_get_policy: { title: "Your limits", read: agentPolicy, wordsStatus: true },
  manage_wallet: { title: "Agent wallet", read: walletRefusal, wordsStatus: true },
  create_job: { title: "Job", read: jobCreated },
  fund_job: { title: "Job", read: jobFunded },
  settle_job: { title: "Job", read: jobSettled },
  get_job_status: { title: "Job", read: jobStatus, wordsStatus: true },
};

/**
 * @param tool the tool that produced the result
 * @param data the result, as received
 * @param ctx whether the step's chart is drawn above
 */
export function factCardFor(
  tool: string,
  data: unknown,
  ctx: FactContext,
): FactCard | "covered" | null {
  const result = rec(data);
  const facts = FACTS[tool];
  if (result === null || facts === undefined) return null;
  try {
    const status = facts.wordsStatus ? null : statusCard(tool, facts.title, result);
    return status ?? facts.read(result, ctx);
  } catch {
    return null;
  }
}
