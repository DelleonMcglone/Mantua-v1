/**
 * Task 081 §6 — the home-team gap and the paired comparison with the
 * sportsbook, from the ledger's own records.
 *
 * One view per game: every scoreable record is turned to the HOME
 * perspective (an away-side row is complemented), and the latest pregame
 * view per game wins. Then, for the games that carry a book reference:
 * the distribution of independent − market, how often the model sits
 * below the book, Brier for both on the same games, the paired per-game
 * Brier difference with a normal-approximation 95% interval, and the
 * home-favourite subgroup. Pure.
 */

import { referenceBpsOf, type ScoredRecord } from "./scoring.ts";
import { lossBrier } from "../calibration/scores.ts";

export interface HomeView {
  providerEventId: string;
  eventStartsAt: Date;
  createdAt: Date;
  modelVersion: string;
  agentHomeBps: number;
  bookHomeBps: number | null;
  homeWon: 0 | 1;
}

export interface Picks {
  /** Games where the side was taken (p ≠ 50%). */
  picks: number;
  correct: number;
  passes: number;
}

export interface HomeGapReport {
  games: number;
  gamesWithBook: number;
  meanGapBps: number | null;
  medianGapBps: number | null;
  /** Share of games where the independent home probability is below the book's. */
  shareBelowBook: number | null;
  agentBrier: number | null;
  bookBrier: number | null;
  /** Mean of per-game (agent − book) Brier; negative favours the agent. */
  pairedBrierDiff: number | null;
  pairedBrierCi95: [number, number] | null;
  agentPicks: Picks;
  bookPicks: Picks;
  homeFavourite: { games: number; agentHitRate: number | null; bookHitRate: number | null };
  byDate: {
    date: string;
    games: number;
    meanGapBps: number | null;
    agentBrier: number | null;
    bookBrier: number | null;
  }[];
}

/** Scoreable records → one home-perspective view per game (latest pregame). */
export function homeViews(records: readonly ScoredRecord[]): HomeView[] {
  const best = new Map<string, HomeView>();
  for (const r of records) {
    if (r.outcome === null || r.voided || r.afterKickoff) continue;
    const flip = r.outcomeIndex !== 0;
    const book = referenceBpsOf(r);
    const v: HomeView = {
      providerEventId: r.providerEventId,
      eventStartsAt: r.eventStartsAt,
      createdAt: r.createdAt,
      modelVersion: r.modelVersion,
      agentHomeBps: flip ? 10_000 - r.agentBps : r.agentBps,
      bookHomeBps: book === null ? null : flip ? 10_000 - book : book,
      homeWon: flip ? (r.outcome === 1 ? 0 : 1) : r.outcome,
    };
    const cur = best.get(r.providerEventId);
    if (!cur || v.createdAt > cur.createdAt) best.set(r.providerEventId, v);
  }
  return [...best.values()].sort((a, b) => a.eventStartsAt.getTime() - b.eventStartsAt.getTime());
}

const mean = (xs: readonly number[]): number | null =>
  xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const brier = (p: number, y: 0 | 1): number => lossBrier(p / 10_000, y);

function picks(views: readonly HomeView[], p: (v: HomeView) => number | null): Picks {
  let n = 0;
  let correct = 0;
  let passes = 0;
  for (const v of views) {
    const x = p(v);
    if (x === null) continue;
    if (x === 5000) {
      passes += 1;
      continue;
    }
    n += 1;
    if (x > 5000 === (v.homeWon === 1)) correct += 1;
  }
  return { picks: n, correct, passes };
}

export function homeGapReport(records: readonly ScoredRecord[]): HomeGapReport {
  const views = homeViews(records);
  const withBook = views.filter(
    (v): v is HomeView & { bookHomeBps: number } => v.bookHomeBps !== null,
  );
  const gaps = withBook.map((v) => v.agentHomeBps - v.bookHomeBps);
  const diffs = withBook.map(
    (v) => brier(v.agentHomeBps, v.homeWon) - brier(v.bookHomeBps, v.homeWon),
  );
  let ci: [number, number] | null = null;
  const d = mean(diffs);
  if (d !== null && diffs.length >= 2) {
    const sd = Math.sqrt(diffs.reduce((a, x) => a + (x - d) ** 2, 0) / (diffs.length - 1));
    const half = (1.96 * sd) / Math.sqrt(diffs.length);
    ci = [d - half, d + half];
  }
  const fav = withBook.filter((v) => v.bookHomeBps > 5000);
  const byDateMap = new Map<string, HomeView[]>();
  for (const v of views) {
    const key = v.eventStartsAt.toISOString().slice(0, 10);
    byDateMap.set(key, [...(byDateMap.get(key) ?? []), v]);
  }
  return {
    games: views.length,
    gamesWithBook: withBook.length,
    meanGapBps: mean(gaps) === null ? null : Math.round(mean(gaps) as number),
    medianGapBps: median(gaps),
    shareBelowBook: gaps.length === 0 ? null : gaps.filter((g) => g < 0).length / gaps.length,
    agentBrier: mean(withBook.map((v) => brier(v.agentHomeBps, v.homeWon))),
    bookBrier: mean(withBook.map((v) => brier(v.bookHomeBps, v.homeWon))),
    pairedBrierDiff: d,
    pairedBrierCi95: ci,
    agentPicks: picks(views, (v) => v.agentHomeBps),
    bookPicks: picks(views, (v) => v.bookHomeBps),
    homeFavourite: {
      games: fav.length,
      agentHitRate:
        fav.length === 0
          ? null
          : fav.filter((v) => v.agentHomeBps > 5000 === (v.homeWon === 1)).length / fav.length,
      bookHitRate: fav.length === 0 ? null : fav.filter((v) => v.homeWon === 1).length / fav.length,
    },
    byDate: [...byDateMap.entries()].map(([date, vs]) => {
      const wb = vs.filter((v): v is HomeView & { bookHomeBps: number } => v.bookHomeBps !== null);
      return {
        date,
        games: vs.length,
        meanGapBps:
          mean(wb.map((v) => v.agentHomeBps - v.bookHomeBps)) === null
            ? null
            : Math.round(mean(wb.map((v) => v.agentHomeBps - v.bookHomeBps)) as number),
        agentBrier: mean(vs.map((v) => brier(v.agentHomeBps, v.homeWon))),
        bookBrier: mean(wb.map((v) => brier(v.bookHomeBps, v.homeWon))),
      };
    }),
  };
}
