/**
 * Task 024 — the versioned correlation model
 * (`docs/exposure/correlation-model.json`) and how it is applied.
 *
 * A fit is a version: its estimates, the data they came from, and when.
 * A refit whose estimates differ is appended as the next version; no
 * version is edited. The version in force at a time is used, and every
 * result names it. An estimate that changes sign between versions is
 * flagged.
 *
 * Between two games, for the home teams' results:
 *   one shared team   ± the same-team estimate: + when the team is at
 *                     home in both or away in both, − otherwise
 *   the same week     the same-week estimate
 *   otherwise         the other-games estimate
 * A portfolio's exposure to two games also carries the direction of each
 * game's net position (which side it wins on).
 */

import { readFileSync } from "node:fs";
import type { Estimates } from "./correlation.ts";
import { PAIR_KINDS, type PairKind } from "./pairs.ts";

export interface CorrelationModel {
  version: number;
  fittedAt: number;
  /** What it was estimated from. */
  data: { source: string; seasons: number[]; games: number; from: string; to: string };
  estimates: Estimates;
}
export interface GameMeta {
  gameId: string;
  home: string;
  away: string;
  week: string;
  /** Track C5 — the game's league; a game without one is read as the NFL (the only league exposure stores today). */
  league?: string;
}

/** The league the Task 024 correlation estimates were fitted on (NFL model errors). */
export const CORRELATION_MODEL_LEAGUE = "nfl";
/** Used when no model is given: every pair of games independent. */
export const INDEPENDENT = "independent";
export const MODEL_URL = new URL(
  "../../../../docs/exposure/correlation-model.json",
  import.meta.url,
);

/** @param url where the model data is (injectable for tests) */
export function readModels(url: URL = MODEL_URL): CorrelationModel[] {
  const doc = JSON.parse(readFileSync(url, "utf8")) as {
    versions: (Omit<CorrelationModel, "fittedAt"> & { fittedAt: string })[];
  };
  return doc.versions
    .map((v) => ({ ...v, fittedAt: Date.parse(v.fittedAt) }))
    .sort((a, b) => a.version - b.version);
}

/** The latest version fitted at or before a time, or null before the first. */
export const modelAt = (
  versions: readonly CorrelationModel[],
  t: number,
): CorrelationModel | null => [...versions].filter((v) => v.fittedAt <= t).at(-1) ?? null;

/** The estimates whose sign differs from the version before. */
export function signFlips(versions: readonly CorrelationModel[], version: number): PairKind[] {
  const now = versions.find((v) => v.version === version);
  const before = [...versions].filter((v) => v.version < version).at(-1);
  if (!now || !before) return [];
  return PAIR_KINDS.filter((k) => now.estimates[k].rho * before.estimates[k].rho < 0);
}

/**
 * The correlation between two games' home-team results under a model.
 * @param m the model, or null for independence
 */
export function homeRho(m: CorrelationModel | null, a: GameMeta, b: GameMeta): number {
  if (!m || a.gameId === b.gameId) return a.gameId === b.gameId ? 1 : 0;
  const shared = [a.home, a.away].find((t) => t === b.home || t === b.away);
  if (shared) {
    const same = (shared === a.home) === (shared === b.home);
    return (same ? 1 : -1) * m.estimates.same_team.rho;
  }
  return a.week === b.week ? m.estimates.same_week.rho : m.estimates.other.rho;
}

/**
 * Track C5 — the correlation between two games' home results with a model per league.
 * Games of different leagues are independent, and a league with no fitted model is
 * shrunk all the way to zero: no estimate is borrowed from another league.
 * @param models each league's correlation model (null = independent)
 */
export function leagueHomeRho(
  models: ReadonlyMap<string, CorrelationModel | null>,
  a: GameMeta,
  b: GameMeta,
): number {
  if (a.gameId === b.gameId) return 1;
  const la = a.league ?? CORRELATION_MODEL_LEAGUE;
  const lb = b.league ?? CORRELATION_MODEL_LEAGUE;
  if (la !== lb) return 0;
  return homeRho(models.get(la) ?? null, a, b);
}

/**
 * The correlation between a portfolio's exposures to two games: the home-result correlation
 * carried through each game's direction.
 * @param direction each game's net direction: +1 when the portfolio gains on the home team, −1 on the away team
 */
export function exposureRho(
  m: CorrelationModel | null,
  games: ReadonlyMap<string, GameMeta>,
  direction: ReadonlyMap<string, number>,
): (a: string, b: string) => number {
  return (a, b) => {
    const [ga, gb] = [games.get(a), games.get(b)];
    if (!ga || !gb) return 0;
    const rho = leagueHomeRho(new Map([[CORRELATION_MODEL_LEAGUE, m]]), ga, gb);
    return rho * (direction.get(a) ?? 1) * (direction.get(b) ?? 1);
  };
}
