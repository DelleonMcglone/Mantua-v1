/**
 * Task 115 — how a team's season went against the market's closing view.
 *
 * Wins above the market: Σ(result − closing probability) over games with a
 * line before kickoff. Against the spread: covers, non-covers and pushes on
 * the closing spread, from the team's side. Both are backward-looking: a
 * team that beat its prices did so in games already played, and the label
 * says whether that is more than luck. Pure.
 */
import { labelFor, wilson, winsAboveMarket } from "./noise.ts";
import {
  MIN_GAMES_TO_JUDGE,
  resultOf,
  round1,
  viewsOf,
  type Interval,
  type NoiseLabel,
  type SeasonGame,
} from "./types.ts";

export interface TeamVsMarket {
  teamKey: string;
  /** Finished games of the season. */
  games: number;
  moneyline: {
    /** Games with a closing price. */
    games: number;
    expectedWins: number;
    actualWins: number;
    winsAbove: Interval | null;
    label: NoiseLabel;
  };
  spread: {
    /** Games with a closing spread. */
    games: number;
    covers: number;
    nonCovers: number;
    pushes: number;
    /** Covers over covers plus non-covers, with its Wilson interval. */
    coverRate: Interval | null;
    /** Mean of (margin + the team's spread), points. */
    avgMarginVsSpread: number | null;
    label: NoiseLabel;
  };
}

const roundInterval = (i: Interval | null, f: (x: number) => number): Interval | null =>
  i === null ? null : { value: f(i.value), lo: f(i.lo), hi: f(i.hi) };

/**
 * @param teamKey canonical key, e.g. `nfl:KC`
 * @param games the season's games
 */
export function teamVsMarket(teamKey: string, games: readonly SeasonGame[]): TeamVsMarket {
  const views = viewsOf(teamKey, games);
  const priced = views.flatMap((v) => {
    const bps = v.game.closingHomeBps;
    if (bps === null) return [];
    return [{ p: (v.home ? bps : 10_000 - bps) / 10_000, result: resultOf(v) }];
  });
  const winsAbove = winsAboveMarket(priced);
  const ats = views.flatMap((v) => {
    const s = v.game.closingHomeSpread;
    return s === null ? [] : [v.margin + (v.home ? s : -s)];
  });
  const covers = ats.filter((x) => x > 0).length;
  const nonCovers = ats.filter((x) => x < 0).length;
  const coverRate = wilson(covers, covers + nonCovers);
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    teamKey,
    games: views.length,
    moneyline: {
      games: priced.length,
      expectedWins: r2(priced.reduce((s, g) => s + g.p, 0)),
      actualWins: priced.reduce((s, g) => s + g.result, 0),
      winsAbove: roundInterval(winsAbove, r2),
      label: labelFor(winsAbove, 0, priced.length, MIN_GAMES_TO_JUDGE, {
        above: "above the market",
        below: "below the market",
      }),
    },
    spread: {
      games: ats.length,
      covers,
      nonCovers,
      pushes: ats.length - covers - nonCovers,
      coverRate: roundInterval(coverRate, (x) => Math.round(x * 1000) / 1000),
      avgMarginVsSpread: ats.length ? round1(ats.reduce((s, x) => s + x, 0) / ats.length) : null,
      label: labelFor(coverRate, 0.5, covers + nonCovers, MIN_GAMES_TO_JUDGE, {
        above: "covered more often",
        below: "covered less often",
      }),
    },
  };
}
