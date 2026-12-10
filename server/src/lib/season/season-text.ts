/**
 * Task 115 — one team's season profile, and the matchup brief's season
 * paragraph written from two of them.
 *
 * The paragraph states what the stored games show, each figure with the
 * games behind it and its noise label, and closes by saying these are
 * past games, not a forecast. It never names a side to back. Pure.
 */
import type { Record3 } from "./records.ts";
import { teamTrends, type TeamTrends } from "./trends.ts";
import { teamVsMarket, type TeamVsMarket } from "./vs-market.ts";
import type { SeasonGame } from "./types.ts";

export interface SeedNote {
  seed: number | null;
  conference: string;
  /** The standings row's update time, ISO. */
  asOf: string;
}

export interface TeamSeasonProfile {
  team: string;
  teamKey: string;
  vsMarket: TeamVsMarket;
  trends: TeamTrends;
  seed: SeedNote | null;
}

/**
 * @param team display name
 * @param teamKey canonical key, e.g. `nfl:KC`
 * @param games the season's games
 * @param seed the team's official seed, or null when none is stored
 */
export function teamSeasonProfile(
  team: string,
  teamKey: string,
  games: readonly SeasonGame[],
  seed: SeedNote | null,
): TeamSeasonProfile {
  return {
    team,
    teamKey,
    vsMarket: teamVsMarket(teamKey, games),
    trends: teamTrends(teamKey, games),
    seed,
  };
}

const EASTERN_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
});
const signed = (x: number): string => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}`;
const rec = (r: Record3): string =>
  `${String(r.wins)}-${String(r.losses)}${r.ties ? `-${String(r.ties)}` : ""}`;
const games = (n: number): string => `${String(n)} game${n === 1 ? "" : "s"}`;

/** One team's sentence. */
export function teamSeasonText(p: TeamSeasonProfile): string {
  const t = p.trends;
  if (p.vsMarket.games === 0) return `${p.team}: no finished games of this season are stored.`;
  const parts = [`${p.team}: ${rec(t.record)} this season`];
  const post = t.playoffRecord;
  if (post.wins + post.losses + post.ties > 0) parts.push(`${rec(post)} in the playoffs`);
  const ml = p.vsMarket.moneyline;
  if (ml.winsAbove) {
    const w = Math.round(ml.winsAbove.value * 10) / 10;
    const how =
      w === 0 ? "level with" : `${Math.abs(w).toFixed(1)} wins ${w > 0 ? "above" : "below"}`;
    parts.push(
      `${how} the closing prices' ${ml.expectedWins.toFixed(1)} over ${games(ml.games)} (${ml.label})`,
    );
  }
  const s = p.vsMarket.spread;
  if (s.games > 0) {
    const pushes = s.pushes ? `, ${String(s.pushes)} push${s.pushes === 1 ? "" : "es"}` : "";
    parts.push(
      `covered ${String(s.covers)} of ${String(s.covers + s.nonCovers)} on the closing spread${pushes} (${s.label})`,
    );
  }
  if (t.turnovers)
    parts.push(
      `turnover margin ${signed(t.turnovers.marginPerGame)} a game over ${games(t.turnovers.games)}`,
    );
  if (t.closeGames.games > 0) parts.push(`${rec(t.closeGames)} in games decided by 8 or fewer`);
  const f = t.recentForm;
  if (f.avgMargin !== null && f.earlierAvgMargin !== null) {
    parts.push(
      `last ${String(f.games)} games ${signed(f.avgMargin)} a game against ${signed(f.earlierAvgMargin)} before (${f.label})`,
    );
  }
  if (p.seed?.seed != null) {
    parts.push(
      `${p.seed.conference} seed ${String(p.seed.seed)} in the standings of ${EASTERN_DAY.format(new Date(p.seed.asOf))}`,
    );
  }
  return `${parts.join("; ")}.`;
}

/**
 * The brief's "Season context" paragraph.
 * @param team the analysed side's profile
 * @param opponent the other side's profile
 */
export function seasonContextText(team: TeamSeasonProfile, opponent: TeamSeasonProfile): string {
  return [
    teamSeasonText(team),
    teamSeasonText(opponent),
    "These are past games, not a forecast: the closing prices already reflect most of what they show.",
  ].join(" ");
}
