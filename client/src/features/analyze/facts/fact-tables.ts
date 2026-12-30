/**
 * Which adapter reads which home-chat tool, and the one way in: a result
 * becomes a card, "covered" when its chart already shows every figure, or
 * null when it cannot be read. An adapter that throws is a result that
 * cannot be read. The four tools the Sports Agent has cards for are drawn
 * by those cards (AgentCards.tsx); only their other statuses come here.
 * Pure.
 */
import { rec } from "../../visualizations/guards.ts";
import type { FactAdapter, FactCard, FactContext } from "./fact-card.ts";
import {
  forecastRecord,
  platforms,
  probabilityGaps,
  scheduleResearch,
  seasonAnalysis,
} from "./facts-analysis.ts";
import { liveState, playByPlay, stadiumWeather } from "./facts-game.ts";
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
  teamStats,
} from "./facts-teams.ts";

/** Tool name → the title of a result that found nothing, and its adapter. */
const FACTS: Readonly<Partial<Record<string, { title: string; read: FactAdapter }>>> = {
  get_sports_slate: { title: "Games and market prices", read: sportsSlate },
  get_nfl_schedule: { title: "NFL schedule", read: nflSchedule },
  get_league_schedule: { title: "Schedule", read: leagueSchedule },
  get_league_standings: { title: "Standings", read: leagueStandings },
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
    return statusCard(tool, facts.title, result) ?? facts.read(result, ctx);
  } catch {
    return null;
  }
}
