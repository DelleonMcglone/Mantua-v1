/**
 * Task 004 (WS1) — team strength as a walk-forward Elo stream, in one
 * pass over every season.
 *
 * Each game produces a forecast at its decision time (kickoff − offset)
 * from ratings updated only with finals whose game had ended by then
 * (kickoff + 3.5 h). Updates use the margin-of-victory multiplier with the
 * autocorrelation correction (`movMultiplier`, FiveThirtyEight's form)
 * when `mov` is on; the home edge (`home` Elo points, 0 at neutral sites)
 * shapes the expected score in the update. Between seasons every rating
 * regresses toward 1500 by `carry` (the preseason prior). The reported
 * `diff` is home minus away WITHOUT the home edge: home field is a
 * separate adjustment (WS2). Pure.
 */

import { GAME_DURATION_MS } from "../benchmark/model-adapters.ts";
import type { BenchGame } from "../benchmark/forecaster.ts";
import { eloExpectedHome, movMultiplier } from "../forecast/elo.ts";

export interface EloStreamParams {
  k: number;
  home: number;
  carry: number;
  mov: boolean;
}

export interface EloPoint {
  /** Home rating minus away rating at the decision time, Elo points. */
  diff: number;
  /** Elo's own home-win probability (diff plus the home edge). */
  pHome: number;
}

const BASE = 1500;

/**
 * @param games every game, any order, any seasons
 * @param offsetMs decision time = kickoff − offsetMs
 */
export function eloStream(
  games: readonly BenchGame[],
  offsetMs: number,
  p: EloStreamParams,
): Map<string, EloPoint> {
  type Ev = { t: number; kind: 0 | 1; g: BenchGame };
  const events: Ev[] = [];
  for (const g of games) {
    events.push({ t: g.kickoffMs - offsetMs, kind: 1, g });
    if (g.homeScore !== null && g.awayScore !== null)
      events.push({ t: g.kickoffMs + GAME_DURATION_MS, kind: 0, g });
  }
  // Finals before forecasts at the same instant: "known at T" includes T.
  events.sort((a, b) => a.t - b.t || a.kind - b.kind);
  const r = new Map<string, number>();
  const get = (t: string) => r.get(t) ?? BASE;
  let season: number | null = null;
  const out = new Map<string, EloPoint>();
  for (const { kind, g } of events) {
    if (season !== null && g.season > season)
      for (const [t, v] of r) r.set(t, BASE + (v - BASE) * p.carry);
    season = Math.max(season ?? g.season, g.season);
    const rh = get(g.home);
    const ra = get(g.away);
    const homePts = g.neutral ? 0 : p.home;
    if (kind === 1) {
      out.set(g.gameId, { diff: rh - ra, pHome: eloExpectedHome(rh, ra, homePts) });
      continue;
    }
    const hs = g.homeScore as number;
    const as = g.awayScore as number;
    const s = hs > as ? 1 : hs < as ? 0 : 0.5;
    const e = eloExpectedHome(rh, ra, homePts);
    const winnerDiff = s === 1 ? rh + homePts - ra : ra - (rh + homePts);
    const delta = p.k * (p.mov ? movMultiplier(hs - as, winnerDiff) : 1) * (s - e);
    r.set(g.home, rh + delta);
    r.set(g.away, ra - delta);
  }
  return out;
}
