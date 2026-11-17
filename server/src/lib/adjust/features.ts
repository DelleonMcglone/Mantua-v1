/**
 * Task 004 — every game's model inputs at one decision time, each read
 * only from data public by then.
 *
 * Decision times: "report" = kickoff − 24 h (after the final injury report
 * for every slot; the brief's Friday forecast for a Sunday game) and
 * "inactives" = kickoff − 1 h (after the inactives list and starter
 * announcements). Features are home minus away. Strength: the v_fix
 * estimator's logit without its venue term and the Elo difference on the
 * logit scale; home field: 1 off neutral sites, with the post-2020 era and
 * linear-trend variants; rest and travel; the QB adjustment in points;
 * the injury load by group. Segment labels ride along for the analysis.
 */

import { decisionTime } from "../benchmark/harness.ts";
import { type BenchGame, type Forecaster, outcomeOf } from "../benchmark/forecaster.ts";
import { weekRange } from "../benchmark/segments.ts";
import { teamWeekKey, type AdjustContext } from "./context.ts";
import type { EloPoint } from "./elo-stream.ts";
import { rowsKnownAt } from "./injuries.ts";
import { GROUPS, injuryLoad } from "./injury-load.ts";
import type { PlayProbs } from "./play-probs.ts";
import { qbAdjustment, type DecisionMode } from "./qb-adjust.ts";
import { qbValueAt } from "./qb-value.ts";
import { restTravelFeatures } from "./rest-travel.ts";
import { playedKey, starterShare } from "./snaps.ts";

export const OFFSET_MS: Record<DecisionMode, number> = {
  report: 24 * 3_600_000,
  inactives: 3_600_000,
};

export interface FeatureRow {
  gameId: string;
  season: number;
  /** Home team code, for the team-specific home-field experiment. */
  homeTeam: string;
  kickoffMs: number;
  y: 0 | 1 | null;
  x: Record<string, number>;
  seg: {
    qbChange: boolean;
    heavyInjury: boolean;
    shortRest: boolean;
    neutral: boolean;
    stage: string;
  };
}

const logit = (p: number): number => Math.log(p / (1 - p));

export async function buildFeatures(
  ctx: AdjustContext,
  games: readonly BenchGame[],
  mode: DecisionMode,
  elo: ReadonlyMap<string, EloPoint>,
  strength: Forecaster,
  probs: PlayProbs,
): Promise<FeatureRow[]> {
  const out: FeatureRow[] = [];
  for (const g of games) {
    const asOf = decisionTime(g, { kind: "offset", hoursBefore: OFFSET_MS[mode] / 3_600_000 });
    const extra = ctx.extras.get(g.gameId);
    const fix = await strength.predict(g.gameId, asOf);
    const e = elo.get(g.gameId);
    if (!fix || !e || !extra) continue;
    const side = (team: string, announced: string | null) => {
      const rows = rowsKnownAt(
        ctx.injuries.get(teamWeekKey(g.season, g.week, team)) ?? [],
        g.kickoffMs,
        asOf,
      );
      const qb = qbAdjustment({
        season: g.season,
        asOfMs: asOf,
        mode,
        starts: ctx.startsByTeam.get(team) ?? [],
        announcedStarter: announced,
        statusOf: (id) => rows.find((r) => r.playerId === id)?.status ?? null,
        qbValue: (id) =>
          qbValueAt(id ? ctx.qbGames.get(id) : undefined, ctx.kickoffOf, asOf, g.season),
        playProb: probs.qbPlay,
      });
      const inj = injuryLoad({
        mode,
        rows,
        missProb: probs.miss,
        shareOf: (id) => starterShare(ctx.snaps, id, ctx.kickoffOf, asOf, g.season),
        playedGame: (id) => ctx.snaps.played.has(playedKey(g.gameId, id)),
      });
      return { qb, inj };
    };
    const h = side(g.home, extra.homeQb);
    const a = side(g.away, extra.awayQb);
    const rt = restTravelFeatures({
      season: g.season,
      home: g.home,
      away: g.away,
      neutral: extra.neutral,
      homeRest: extra.homeRest,
      awayRest: extra.awayRest,
      kickoffHourEt: extra.kickoffHourEt,
    });
    const home = extra.neutral ? 0 : 1;
    const x: Record<string, number> = {
      const: 1,
      fixLogit: logit(Math.min(0.99, Math.max(0.01, fix.pHomeWin))),
      eloLogit: (e.diff * Math.LN10) / 400,
      home,
      neutralHome: 1 - home,
      international: extra.international ? 1 : 0,
      homePost2020: g.season >= 2020 ? home : 0,
      homeTrend: home * ((g.season - 2020) / 5),
      ...rt,
      qbAdj: h.qb.points - a.qb.points,
      olCluster: h.inj.olCluster - a.inj.olCluster,
    };
    for (const grp of GROUPS) x[`inj${grp}`] = h.inj[grp] - a.inj[grp];
    out.push({
      gameId: g.gameId,
      season: g.season,
      homeTeam: g.home,
      kickoffMs: g.kickoffMs,
      y: outcomeOf(g),
      x,
      seg: {
        qbChange: h.qb.change || a.qb.change,
        heavyInjury: h.inj.starters >= 3 || a.inj.starters >= 3,
        shortRest: (extra.homeRest ?? 7) <= 4 || (extra.awayRest ?? 7) <= 4,
        neutral: extra.neutral,
        stage: weekRange(g),
      },
    });
  }
  return out;
}
