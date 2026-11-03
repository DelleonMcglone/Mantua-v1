/**
 * Task 085/086 — shared plumbing for the team-strength replay and its
 * validation script: loading nflverse inputs, turning a season into game
 * rows, scoring forecasts, bootstrapping paired differences, and running
 * each candidate over a season. Pure except `loadText`.
 */

import { gunzipSync } from "node:zlib";
import { existsSync, readFileSync } from "node:fs";
import { runElo, type EloParams } from "../elo.ts";
import { nflverseToGameRow, parseNflverseGames, type NflverseGame } from "../nflverse.ts";
import {
  fitEfficiency,
  matchupFeatures,
  predictHomeBps,
  type EfficiencyFit,
  type TrainingGame,
} from "./efficiency-model.ts";
import type { TeamGameLine } from "./pbp.ts";
import { buildSnapshot, type AdjustmentParams } from "./snapshot.ts";

export type Row = ReturnType<typeof nflverseToGameRow> & {
  gameDate: string;
  closingHomeBps: number | null;
};
export interface Forecast {
  id: string;
  week: number;
  p: number;
  y: 0 | 1;
  closing: number | null;
  home: string;
  away: string;
}
export type Ablation = Parameters<typeof matchupFeatures>[3];
export type Featured = { row: Row; x: TrainingGame["x"] };

export const fmt = (n: number | null, d = 4): string => (n === null ? "—" : n.toFixed(d));

export async function loadText(url: string, local?: string): Promise<string> {
  if (local && existsSync(local)) return readFileSync(local, "utf8");
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${url}: ${String(res.status)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return url.endsWith(".gz") ? gunzipSync(buf).toString("utf8") : buf.toString("utf8");
}

export const toDate = (ms: number): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));

export function seasonRows(csv: string, season: number): Row[] {
  return parseNflverseGames(csv, season)
    .filter((g: NflverseGame) => g.homeScore !== null)
    .map((g) => ({
      ...nflverseToGameRow(g),
      gameDate: toDate(g.kickoffMs),
      closingHomeBps: g.closingHomeBps,
    }))
    .sort((a, b) => a.startsAt - b.startsAt);
}

export const brier = (f: readonly Forecast[]): number | null =>
  f.length ? f.reduce((s, x) => s + (x.p - x.y) ** 2, 0) / f.length : null;
export const logLoss = (f: readonly Forecast[]): number | null =>
  f.length
    ? f.reduce(
        (s, x) =>
          s - (x.y === 1 ? Math.log(Math.max(1e-6, x.p)) : Math.log(Math.max(1e-6, 1 - x.p))),
        0,
      ) / f.length
    : null;
export const accuracy = (f: readonly Forecast[]): number | null => {
  const picks = f.filter((x) => x.p !== 0.5);
  return picks.length ? picks.filter((x) => x.p > 0.5 === (x.y === 1)).length / picks.length : null;
};
export const homeResidual = (f: readonly Forecast[]): number | null =>
  f.length ? f.reduce((s, x) => s + (x.p - x.y), 0) / f.length : null;
export const meanP = (f: readonly Forecast[]): number | null =>
  f.length ? f.reduce((s, x) => s + x.p, 0) / f.length : null;
export const winRate = (f: readonly Forecast[]): number | null =>
  f.length ? f.filter((x) => x.y === 1).length / f.length : null;

/** Seeded bootstrap on the paired per-game Brier difference a − b (same ids). */
export function bootstrapDiff(
  a: readonly Forecast[],
  b: readonly Forecast[],
  n = 2000,
): { mean: number; lo: number; hi: number } | null {
  const bm = new Map(b.map((x) => [x.id, x]));
  const d = a
    .filter((x) => bm.has(x.id))
    .map((x) => (x.p - x.y) ** 2 - ((bm.get(x.id) as Forecast).p - x.y) ** 2);
  if (d.length < 2) return null;
  let seed = 20261103;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const means: number[] = [];
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = 0; j < d.length; j += 1) s += d[Math.floor(rnd() * d.length)];
    means.push(s / d.length);
  }
  means.sort((x, y) => x - y);
  return {
    mean: d.reduce((s, x) => s + x, 0) / d.length,
    lo: means[Math.floor(0.025 * n)],
    hi: means[Math.floor(0.975 * n)],
  };
}

export const outcome = (r: Row): 0 | 1 | null =>
  r.final && r.homeScore !== r.awayScore ? (r.homeScore > r.awayScore ? 1 : 0) : null;

export function asForecasts(rows: readonly Row[], p: (r: Row) => number | null): Forecast[] {
  const out: Forecast[] = [];
  for (const r of rows) {
    const y = outcome(r);
    const x = p(r);
    if (y === null || x === null) continue;
    out.push({
      id: r.id,
      week: r.week,
      p: x,
      y,
      closing: r.closingHomeBps,
      home: r.home,
      away: r.away,
    });
  }
  return out;
}

export function eloSeason(
  rows: Row[],
  seed: Map<string, number>,
  p: EloParams,
): { forecasts: Forecast[]; ratings: Map<string, number> } {
  const { forecasts, ratings } = runElo(rows, seed, p);
  const byId = new Map(forecasts.map((f) => [f.id, f.homeProbabilityBps / 10_000]));
  return { forecasts: asForecasts(rows, (r) => byId.get(r.id) ?? null), ratings };
}

export function efficiencyFeatures(
  rows: Row[],
  lines: TeamGameLine[],
  priors: Map<string, number>,
  season: number,
  adj: AdjustmentParams,
  ablate: Ablation = {},
  ingestedAt = "replay",
): Featured[] {
  return rows.map((r) => {
    const mk = (team: string, opp: string) =>
      buildSnapshot({
        team,
        opponent: opp,
        season,
        week: r.week,
        seasonType: "REG",
        asOfDate: r.gameDate,
        lines,
        priorRatings: priors,
        ingestedAt,
        params: adj,
      });
    return {
      row: r,
      x: matchupFeatures(mk(r.home, r.away), mk(r.away, r.home), r.neutral, ablate),
    };
  });
}

export const trainingGames = (feats: readonly Featured[]): TrainingGame[] =>
  feats
    .filter((f) => f.row.final)
    .map((f) => ({
      x: f.x,
      margin: f.row.homeScore - f.row.awayScore,
      homeWon: f.row.homeScore > f.row.awayScore ? 1 : 0,
    }));

export const predict = (fit: EfficiencyFit, feats: readonly Featured[]): Forecast[] =>
  asForecasts(
    feats.map((f) => f.row),
    (r) => {
      const f = feats.find((z) => z.row.id === r.id);
      return f ? predictHomeBps(fit, f.x) / 10_000 : null;
    },
  );

export { fitEfficiency };
