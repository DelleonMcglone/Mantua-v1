/**
 * Task 005 — independent model 3's inputs: box-score rates from nflverse
 * weekly team stats (no EPA, no points, no market), so its errors differ
 * from the margin and efficiency models.
 *
 * Per team, at a decision time: yards per play gained and allowed,
 * giveaways and takeaways per game, sack rate allowed and generated, and
 * penalty yards per game, each the mean over the current season's games
 * that had ENDED by then, blended with last season's full-season mean as
 * if it were `k` games (the preseason prior). Defence comes from the
 * opponent's row of the same game. Pure; the parser reads the CSV.
 */

import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import { num, readCsv, str } from "../adjust/csv.ts";
import { teamCode } from "../adjust/teams.ts";

export interface TeamStatGame {
  gameId: string;
  season: number;
  team: string;
  opponent: string;
  yards: number;
  plays: number;
  giveaways: number;
  sacks: number;
  dropbacks: number;
  penaltyYards: number;
}

export function parseTeamStats(csv: string, into: TeamStatGame[] = []): TeamStatGame[] {
  for (const r of readCsv(csv)) {
    const gameId = str(r["game_id"]);
    if (!gameId || r["season_type"] === "PRE") continue;
    const n = (k: string) => num(r[k]) ?? 0;
    into.push({
      gameId,
      season: n("season"),
      team: teamCode(r["team"] ?? ""),
      opponent: teamCode(r["opponent_team"] ?? ""),
      yards: n("passing_yards") + n("rushing_yards"),
      plays: n("attempts") + n("carries") + n("sacks_suffered"),
      giveaways:
        n("passing_interceptions") +
        n("rushing_fumbles_lost") +
        n("receiving_fumbles_lost") +
        n("sack_fumbles_lost"),
      sacks: n("sacks_suffered"),
      dropbacks: n("attempts") + n("sacks_suffered"),
      penaltyYards: n("penalty_yards"),
    });
  }
  return into;
}

export const STAT_KEYS = [
  "yppOff",
  "yppDef",
  "giveaways",
  "takeaways",
  "sackOff",
  "sackDef",
  "penalties",
] as const;
export type TeamRates = Record<(typeof STAT_KEYS)[number], number>;

function gameRates(own: TeamStatGame, opp: TeamStatGame | undefined): TeamRates {
  const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
  return {
    yppOff: ratio(own.yards, own.plays),
    yppDef: opp ? ratio(opp.yards, opp.plays) : 0,
    giveaways: own.giveaways,
    takeaways: opp ? opp.giveaways : 0,
    sackOff: ratio(own.sacks, own.dropbacks),
    sackDef: opp ? ratio(opp.sacks, opp.dropbacks) : 0,
    penalties: own.penaltyYards,
  };
}

const mean = (rs: readonly TeamRates[]): TeamRates | null =>
  rs.length === 0
    ? null
    : (Object.fromEntries(
        STAT_KEYS.map((k) => [k, rs.reduce((s, r) => s + r[k], 0) / rs.length]),
      ) as TeamRates);

/**
 * A team's blended rates at `asOfMs`.
 * @param k weight of last season's mean, in games
 */
export function teamRatesAt(
  rows: readonly TeamStatGame[],
  team: string,
  season: number,
  asOfMs: number,
  kickoffOf: (gameId: string) => number | undefined,
  k: number,
): TeamRates {
  const byGame = new Map<string, TeamStatGame[]>();
  for (const r of rows)
    if (r.season === season || r.season === season - 1)
      byGame.set(r.gameId, [...(byGame.get(r.gameId) ?? []), r]);
  const ratesFor = (s: number, known: boolean) =>
    rows
      .filter((r) => r.team === team && r.season === s)
      .filter(
        (r) =>
          !known || (kickoffOf(r.gameId) ?? Number.POSITIVE_INFINITY) + GAME_DURATION_MS <= asOfMs,
      )
      .map((r) =>
        gameRates(
          r,
          byGame.get(r.gameId)?.find((o) => o.team === r.opponent),
        ),
      );
  const cur = ratesFor(season, true);
  const prev = mean(ratesFor(season - 1, false));
  const curMean = mean(cur);
  const zero = Object.fromEntries(STAT_KEYS.map((key) => [key, 0])) as TeamRates;
  const p = prev ?? curMean ?? zero;
  const c = curMean ?? p;
  const w = prev ? k : 0;
  return Object.fromEntries(
    STAT_KEYS.map((key) => [key, (cur.length * c[key] + w * p[key]) / Math.max(1, cur.length + w)]),
  ) as TeamRates;
}
