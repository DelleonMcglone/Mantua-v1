/**
 * Scoring the schedule leagues' shadow Elo, and the promotion rule it must
 * pass before any league's number is shown (owner, 2026-12-15: shadow
 * first, D-163). Declared here and in docs/forecast/schedule-shadow-models.md
 * BEFORE the first forecast was recorded; changing it is a new rule that
 * starts its own count.
 *
 * The rule, per league, on the 24 h checkpoint (the earlier, harder one):
 *   1. At least MIN_PAIRED_GAMES finished games with both a model forecast
 *      and a stored sportsbook line (two-way and soccer alike).
 *   2. The model's mean Brier score minus the line's, game by game, has a
 *      95% bootstrap interval entirely below zero (the model is better
 *      than the book, not merely level with it).
 *   3. The model's own calibration error (ECE) is at most MAX_ECE.
 * Passing makes a league a candidate for the owner to promote. Nothing
 * here promotes, shows or trades on anything.
 *
 * Brier is the multi-class form: the sum over results of (p − outcome)²,
 * so a two-way game and a soccer game are on their own league's scale.
 * Pure.
 */
import { bootstrapMeanCi } from "../../calibration/bootstrap.ts";
import {
  type EloFinal,
  type LeagueEloParams,
  type LeagueRatings,
  applyFinal,
  forecastGame,
  rateLeague,
} from "./model.ts";

export const MIN_PAIRED_GAMES = 300;
export const MAX_ECE = 0.03;
export const RULE_VERSION = "schedule-shadow-rule-v1";

/** Probabilities for one game, home/away(/draw), as shares of 1. */
export interface Probs {
  home: number;
  away: number;
  draw?: number;
}

/** 0 home win, 1 away win, 2 level. */
export type Result = 0 | 1 | 2;

export function resultOf(homeScore: number, awayScore: number): Result {
  return homeScore > awayScore ? 0 : homeScore < awayScore ? 1 : 2;
}

/** Multi-class Brier. A level two-way game counts each side as half. */
export function brier(p: Probs, r: Result): number {
  const o =
    p.draw === undefined
      ? r === 2
        ? { home: 0.5, away: 0.5, draw: 0 }
        : { home: r === 0 ? 1 : 0, away: r === 1 ? 1 : 0, draw: 0 }
      : { home: r === 0 ? 1 : 0, away: r === 1 ? 1 : 0, draw: r === 2 ? 1 : 0 };
  return (
    (p.home - o.home) ** 2 +
    (p.away - o.away) ** 2 +
    (p.draw === undefined ? 0 : (p.draw - o.draw) ** 2)
  );
}

/** Expected calibration error of the home-win probability, ten equal bins. */
export function homeEce(rows: readonly { p: number; won: boolean }[]): number | null {
  if (rows.length === 0) return null;
  const bins = Array.from({ length: 10 }, () => ({ n: 0, p: 0, hit: 0 }));
  for (const r of rows) {
    const b = bins[Math.max(0, Math.min(9, Math.floor(r.p * 10)))];
    b.n += 1;
    b.p += r.p;
    b.hit += r.won ? 1 : 0;
  }
  let e = 0;
  for (const b of bins) if (b.n > 0) e += (b.n / rows.length) * Math.abs(b.p / b.n - b.hit / b.n);
  return e;
}

export interface ScoredGame {
  model: Probs;
  /** The sportsbook line at the same moment, when one was stored. */
  line: Probs | null;
  result: Result;
}

export interface LeagueScore {
  games: number;
  modelBrier: number | null;
  /** Over games that also have a line. */
  paired: number;
  pairedModelBrier: number | null;
  pairedLineBrier: number | null;
  /** Mean of (model − line) Brier, with its 95% interval. Negative favours the model. */
  diff: { mean: number; lo: number; hi: number } | null;
  ece: number | null;
  verdict: "candidate" | "not yet" | "fails";
  reasons: string[];
}

export function scoreLeague(games: readonly ScoredGame[]): LeagueScore {
  const model = games.map((g) => brier(g.model, g.result));
  const paired = games.filter((g): g is ScoredGame & { line: Probs } => g.line !== null);
  const diffs = paired.map((g) => brier(g.model, g.result) - brier(g.line, g.result));
  const ci = bootstrapMeanCi(diffs);
  const mean = (xs: readonly number[]) =>
    xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
  const ece = homeEce(games.map((g) => ({ p: g.model.home, won: g.result === 0 })));
  const reasons: string[] = [];
  const enough = ci !== null && paired.length >= MIN_PAIRED_GAMES;
  if (!enough) {
    reasons.push(`${String(paired.length)} of ${String(MIN_PAIRED_GAMES)} paired games`);
  }
  const beatsLine = ci !== null && ci.hi < 0;
  if (ci !== null && !beatsLine) {
    reasons.push("not better than the sportsbook line (interval reaches zero or above)");
  }
  const calibrated = ece !== null && ece <= MAX_ECE;
  if (ece !== null && !calibrated) {
    reasons.push(`calibration error ${ece.toFixed(3)} above ${String(MAX_ECE)}`);
  }
  const verdict: LeagueScore["verdict"] = !enough
    ? "not yet"
    : beatsLine && calibrated
      ? "candidate"
      : "fails";
  return {
    games: games.length,
    modelBrier: mean(model),
    paired: paired.length,
    pairedModelBrier: mean(paired.map((g) => brier(g.model, g.result))),
    pairedLineBrier: mean(paired.map((g) => brier(g.line, g.result))),
    diff: ci ? { mean: ci.mean, lo: ci.lo, hi: ci.hi } : null,
    ece,
    verdict,
    reasons,
  };
}

/** A stored final with the line read before it, for the walk-forward backtest. */
export interface BacktestFinal extends EloFinal {
  lineHomeBps: number | null;
  lineDrawBps: number | null;
}

/**
 * Walk forward through a league's stored finals: each game is forecast
 * with the ratings from the games before it only, then rated. Evidence
 * about the settings, not the promotion test (that is prospective only).
 */
export function backtestLeague(
  finals: readonly BacktestFinal[],
  p: LeagueEloParams,
): { scored: ScoredGame[]; skipped: number } {
  const sorted = [...finals].sort((a, b) => a.startsAt - b.startsAt);
  const scored: ScoredGame[] = [];
  let skipped = 0;
  const ratings: LeagueRatings = rateLeague([], p);
  let i = 0;
  while (i < sorted.length) {
    // Games that start at the same moment are all forecast before any of
    // them is rated: none may see another's result.
    const at = sorted[i].startsAt;
    const batch: BacktestFinal[] = [];
    while (i < sorted.length && sorted[i].startsAt === at) {
      batch.push(sorted[i]);
      i += 1;
    }
    for (const g of batch) {
      const f = forecastGame(ratings, g.home, g.away, g.neutral, g.startsAt, p);
      if (f === null) {
        skipped += 1;
        continue;
      }
      const line: Probs | null =
        g.lineHomeBps === null || (p.drawRate !== undefined && g.lineDrawBps === null)
          ? null
          : {
              home: g.lineHomeBps / 10_000,
              away: (10_000 - g.lineHomeBps - (g.lineDrawBps ?? 0)) / 10_000,
              ...(p.drawRate !== undefined ? { draw: (g.lineDrawBps ?? 0) / 10_000 } : {}),
            };
      scored.push({
        model: {
          home: f.homeBps / 10_000,
          away: f.awayBps / 10_000,
          ...(f.drawBps !== undefined ? { draw: f.drawBps / 10_000 } : {}),
        },
        line,
        result: resultOf(g.homeScore, g.awayScore),
      });
    }
    for (const g of batch) applyFinal(ratings, g, p);
  }
  return { scored, skipped };
}
