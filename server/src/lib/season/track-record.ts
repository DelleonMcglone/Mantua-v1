/**
 * Task 115 — Mantua's own season record against the reference price.
 *
 * From the scored forecast ledger (the `/api/calibration` read): one view
 * per game (twin event ids map to one game id), the latest one logged
 * before kickoff, turned to the home side, so a game counts once. Per team and
 * overall: the agent's and the reference's Brier and the paired
 * difference with the seeded bootstrap interval every report uses. Per
 * favourite band of the reference price: the agent's mean, the
 * reference's mean and how often the favourite won. Where the agent has
 * been worse than the price, the agent should trust the price. Pure.
 */
import { bootstrapMeanCi } from "../calibration/bootstrap.ts";
import { lossBrier } from "../calibration/scores.ts";
import { isScoreable, referenceBpsOf, type ScoredRecord } from "../forecast/scoring.ts";
import { EVALUATION_SOURCES } from "../forecast/team-strength/shadow-report.ts";
import { labelFor } from "./noise.ts";
import { MIN_TRACK_GAMES, round3, type Interval, type NoiseLabel } from "./types.ts";

export interface TrackGame {
  /** The merged season game's id: twin event ids map to the same one. */
  gameId: string;
  homeKey: string;
  awayKey: string;
}

export interface TrackLine {
  games: number;
  agentBrier: number | null;
  referenceBrier: number | null;
  /** Agent minus reference Brier, per game; positive means the agent did worse. */
  difference: Interval | null;
  label: NoiseLabel;
}

export interface TrackRecord {
  overall: TrackLine;
  byTeam: (TrackLine & { teamKey: string })[];
  byBand: {
    band: string;
    games: number;
    agentMean: number;
    referenceMean: number;
    winRate: number;
  }[];
}

interface Scored extends TrackGame {
  agentHome: number;
  refHome: number;
  homeWon: 0 | 1;
}

const BANDS: readonly [string, number, number][] = [
  ["50–60%", 0.5, 0.6],
  ["60–70%", 0.6, 0.7],
  ["70–80%", 0.7, 0.8],
  ["80–100%", 0.8, 1.01],
];

function line(games: readonly Scored[]): TrackLine {
  const a = games.map((g) => lossBrier(g.agentHome, g.homeWon));
  const r = games.map((g) => lossBrier(g.refHome, g.homeWon));
  const mean = (xs: number[]) =>
    xs.length ? round3(xs.reduce((s, x) => s + x, 0) / xs.length) : null;
  const ci = bootstrapMeanCi(a.map((x, n) => x - r[n]));
  const difference = ci ? { value: round3(ci.mean), lo: round3(ci.lo), hi: round3(ci.hi) } : null;
  return {
    games: games.length,
    agentBrier: mean(a),
    referenceBrier: mean(r),
    difference,
    label: labelFor(difference, 0, games.length, MIN_TRACK_GAMES, {
      above: "agent worse",
      below: "agent better",
    }),
  };
}

/**
 * @param records the scored ledger (readScoredRecords)
 * @param teamsOf a ledger event id's two teams, or null when it is not a game of the season
 */
export function trackRecord(
  records: readonly ScoredRecord[],
  teamsOf: (providerEventId: string) => TrackGame | null,
): TrackRecord {
  const latest = new Map<string, { r: ScoredRecord; t: TrackGame }>();
  for (const r of records) {
    const t = teamsOf(r.providerEventId);
    // Shadow-model and checkpoint rows are another model's forecasts (Task 090).
    if (EVALUATION_SOURCES.has(r.source)) continue;
    if (t === null || !isScoreable(r) || referenceBpsOf(r) === null) continue;
    const seen = latest.get(t.gameId);
    if (!seen || seen.r.createdAt < r.createdAt) latest.set(t.gameId, { r, t });
  }
  const scored: Scored[] = [...latest.values()].map(({ r, t }) => {
    const home = r.outcomeIndex === 0;
    const agent = r.agentBps / 10_000;
    const ref = (referenceBpsOf(r) ?? 0) / 10_000;
    const won = r.outcome === 1;
    return {
      ...t,
      agentHome: home ? agent : 1 - agent,
      refHome: home ? ref : 1 - ref,
      homeWon: won === home ? 1 : 0,
    };
  });
  const teams = [...new Set(scored.flatMap((g) => [g.homeKey, g.awayKey]))].sort();
  const byBand = BANDS.flatMap(([band, lo, hi]) => {
    const fav = scored.flatMap((g) => {
      const homeFav = g.refHome >= 0.5;
      const ref = homeFav ? g.refHome : 1 - g.refHome;
      if (ref < lo || ref >= hi) return [];
      return [
        {
          ref,
          agent: homeFav ? g.agentHome : 1 - g.agentHome,
          won: (g.homeWon === 1) === homeFav ? 1 : 0,
        },
      ];
    });
    if (fav.length === 0) return [];
    const m = (f: (x: (typeof fav)[number]) => number) =>
      round3(fav.reduce((s, x) => s + f(x), 0) / fav.length);
    return [
      {
        band,
        games: fav.length,
        agentMean: m((x) => x.agent),
        referenceMean: m((x) => x.ref),
        winRate: m((x) => x.won),
      },
    ];
  });
  return {
    overall: line(scored),
    byTeam: teams.map((k) => ({
      teamKey: k,
      ...line(scored.filter((g) => g.homeKey === k || g.awayKey === k)),
    })),
    byBand,
  };
}
