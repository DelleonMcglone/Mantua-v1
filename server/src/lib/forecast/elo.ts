/**
 * Task 083 (Phase 4) — an Elo-style team rating as an EXPERIMENT, run in
 * the replay only; nothing in production reads it.
 *
 * Standard form: expected home score E = 1 / (1 + 10^(−(Rh + H − Ra)/400)),
 * update R += K · (S − E) with a margin multiplier, ratings regressed
 * toward the mean between seasons. Seeded from the previous season when
 * the caller supplies it (the brief's "preseason prior"), otherwise from
 * 1500 for everyone. Every rating used for a game is the rating BEFORE
 * that game; the update happens after. Pure.
 */

import type { GameRow } from "./reconstruct.ts";

export interface EloParams {
  k: number;
  /** Home advantage in rating points. */
  home: number;
  /** Share of the distance to 1500 kept between seasons (1 = no regression). */
  carry: number;
  base: number;
  /** Margin-of-victory multiplier on (off = plain K). */
  mov?: boolean;
}

export const DEFAULT_ELO: EloParams = { k: 20, home: 55, carry: 2 / 3, base: 1500, mov: true };

export const eloExpectedHome = (rh: number, ra: number, home: number): number =>
  1 / (1 + Math.pow(10, -(rh + home - ra) / 400));

/** Margin-of-victory multiplier (FiveThirtyEight form, simplified). */
export function movMultiplier(margin: number, ratingDiff: number): number {
  return (
    Math.log(Math.abs(margin) + 1) *
    (2.2 / ((ratingDiff > 0 ? ratingDiff : -ratingDiff) * 0.001 + 2.2))
  );
}

export interface EloForecast {
  id: string;
  week: number | null;
  startsAt: number;
  homeProbabilityBps: number;
  outcome: 0 | 1 | null;
}

/** Run a season chronologically; returns the pre-game forecasts and the final ratings. */
export function runElo(
  games: readonly GameRow[],
  seed: ReadonlyMap<string, number> = new Map(),
  p: EloParams = DEFAULT_ELO,
): { forecasts: EloForecast[]; ratings: Map<string, number> } {
  const r = new Map<string, number>();
  const get = (t: string) => r.get(t) ?? seed.get(t) ?? p.base;
  const forecasts: EloForecast[] = [];
  for (const g of [...games].sort((a, b) => a.startsAt - b.startsAt)) {
    const rh = get(g.home);
    const ra = get(g.away);
    const homePts = g.neutral ? 0 : p.home;
    const e = eloExpectedHome(rh, ra, homePts);
    forecasts.push({
      id: g.id,
      week: g.week ?? null,
      startsAt: g.startsAt,
      homeProbabilityBps: Math.round(e * 10_000),
      outcome: !g.final || g.homeScore === g.awayScore ? null : g.homeScore > g.awayScore ? 1 : 0,
    });
    if (!g.final) continue;
    const s = g.homeScore > g.awayScore ? 1 : g.homeScore < g.awayScore ? 0 : 0.5;
    const margin = g.homeScore - g.awayScore;
    const winnerDiff = s === 1 ? rh + homePts - ra : ra - (rh + homePts);
    const delta = p.k * (p.mov === false ? 1 : movMultiplier(margin, winnerDiff)) * (s - e);
    r.set(g.home, rh + delta);
    r.set(g.away, ra - delta);
  }
  return { forecasts, ratings: r };
}

/** End-of-season ratings regressed toward the base for the next season's seed. */
export function regressToMean(
  ratings: ReadonlyMap<string, number>,
  p: EloParams = DEFAULT_ELO,
): Map<string, number> {
  return new Map([...ratings].map(([t, v]) => [t, p.base + (v - p.base) * p.carry]));
}
