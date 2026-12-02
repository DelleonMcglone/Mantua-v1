/**
 * Task 004 (WS3, WS4) — how often a listed player actually plays, by
 * report status, estimated on TRAINING seasons only.
 *
 * Quarterbacks: among incumbents (the team's previous starter) listed
 * Questionable or Doubtful, the share who started. Other players: among
 * starter-level players (snap share ≥ 0.5 at kickoff − 24 h) listed
 * Questionable or Doubtful, the share who took no snap. Defaults apply
 * when a status has fewer than 20 cases. Pure.
 */

import type { AdjustContext } from "./context.ts";
import { STARTER_SHARE } from "./injury-load.ts";
import { playedKey, starterShare } from "./snaps.ts";
import { assertTrainable } from "../vault/seasons.ts";

export interface PlayProbs {
  qbPlay: { Questionable: number; Doubtful: number };
  miss: { Questionable: number; Doubtful: number };
  n: { qbQ: number; qbD: number; q: number; d: number };
}

export const DEFAULT_PROBS: PlayProbs = {
  qbPlay: { Questionable: 0.75, Doubtful: 0.2 },
  miss: { Questionable: 0.25, Doubtful: 0.8 },
  n: { qbQ: 0, qbD: 0, q: 0, d: 0 },
};

const share = (hits: number, n: number, fallback: number): number =>
  n >= 20 ? hits / n : fallback;

export function estimatePlayProbs(ctx: AdjustContext, trainSeasons: readonly number[]): PlayProbs {
  assertTrainable(trainSeasons, "estimatePlayProbs");
  const c = { qbQ: [0, 0], qbD: [0, 0], q: [0, 0], d: [0, 0] };
  for (const g of ctx.games) {
    if (!trainSeasons.includes(g.season)) continue;
    const x = ctx.extras.get(g.gameId);
    for (const [team, starter] of [
      [g.home, x?.homeQb],
      [g.away, x?.awayQb],
    ] as const) {
      const rows = ctx.injuries.get(`${String(g.season)}|${String(g.week)}|${team}`) ?? [];
      const prev = (ctx.startsByTeam.get(team) ?? [])
        .filter((s) => s.kickoffMs < g.kickoffMs)
        .sort((a, b) => b.kickoffMs - a.kickoffMs)
        .at(0);
      for (const r of rows) {
        if (r.status === "Out") continue;
        if (r.position === "QB") {
          if (prev?.qb !== r.playerId) continue;
          const bucket = r.status === "Questionable" ? c.qbQ : c.qbD;
          bucket[0] += starter === r.playerId ? 1 : 0;
          bucket[1] += 1;
          continue;
        }
        if (
          starterShare(
            ctx.snaps,
            r.playerId,
            ctx.kickoffOf,
            g.kickoffMs - 24 * 3_600_000,
            g.season,
          ) < STARTER_SHARE
        )
          continue;
        const bucket = r.status === "Questionable" ? c.q : c.d;
        bucket[0] += ctx.snaps.played.has(playedKey(g.gameId, r.playerId)) ? 0 : 1;
        bucket[1] += 1;
      }
    }
  }
  const d = DEFAULT_PROBS;
  return {
    qbPlay: {
      Questionable: share(c.qbQ[0], c.qbQ[1], d.qbPlay.Questionable),
      Doubtful: share(c.qbD[0], c.qbD[1], d.qbPlay.Doubtful),
    },
    miss: {
      Questionable: share(c.q[0], c.q[1], d.miss.Questionable),
      Doubtful: share(c.d[0], c.d[1], d.miss.Doubtful),
    },
    n: { qbQ: c.qbQ[1], qbD: c.qbD[1], q: c.q[1], d: c.d[1] },
  };
}
