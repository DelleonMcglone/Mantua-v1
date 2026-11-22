/**
 * Task 024 — exposure by game outcome and by team.
 *
 * By game: every position on a game is combined into one P&L for each
 * outcome (the home team wins, the away team wins, a tie, a void), so
 * positions on both teams of a game offset each other. The game's
 * largest loss is the worst of the four.
 *
 * By team: everything that depends on one team winning, across games and
 * weeks: what is at risk on it, and what it pays if the team wins every
 * game it is in.
 *
 * A position pays 1 per contract when its team wins and nothing when it
 * loses; a tie and a void pay what its contract's rules say (Task 013).
 * Pure.
 */

import { r2, type ExposurePosition } from "./types.ts";

export const OUTCOMES = ["home", "away", "tie", "void"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** What a position is worth in an outcome of its game, less what it cost. */
export function pnlIn(p: ExposurePosition, outcome: Outcome): number {
  const pay =
    outcome === "tie"
      ? p.tiePayout
      : outcome === "void"
        ? p.voidRefund
        : (outcome === "home") === p.paysOnHome
          ? 1
          : 0;
  return p.contracts * pay - p.cost;
}

/** @param positions the open positions @returns each game's P&L per outcome and its largest loss, worst first */
export function byGameOutcome(positions: readonly ExposurePosition[]) {
  return [...new Set(positions.map((p) => p.gameId))]
    .map((gameId) => {
      const mine = positions.filter((p) => p.gameId === gameId);
      const pnl = Object.fromEntries(
        OUTCOMES.map((o) => [o, r2(mine.reduce((a, p) => a + pnlIn(p, o), 0))]),
      ) as Record<Outcome, number>;
      return {
        gameId,
        week: mine.at(0)?.week ?? "",
        positions: mine.length,
        cost: r2(mine.reduce((a, p) => a + p.cost, 0)),
        pnl,
        /** The worst outcome's P&L (zero or negative): what the game can lose. */
        maxLoss: r2(Math.min(...OUTCOMES.map((o) => pnl[o]), 0)),
        bothSides: new Set(mine.map((p) => p.paysOnHome)).size > 1,
      };
    })
    .sort((a, b) => a.maxLoss - b.maxLoss || a.gameId.localeCompare(b.gameId));
}

/** @param positions the open positions @returns each team's dependent exposure across games and weeks, largest first */
export function byTeam(positions: readonly ExposurePosition[]) {
  return [...new Set(positions.map((p) => p.teamKey))]
    .map((teamKey) => {
      const mine = positions.filter((p) => p.teamKey === teamKey);
      const cost = mine.reduce((a, p) => a + p.cost, 0);
      return {
        teamKey,
        positions: mine.length,
        games: new Set(mine.map((p) => p.gameId)).size,
        weeks: [...new Set(mine.map((p) => p.week))].sort(),
        /** Lost if the team loses every game it is in. */
        atRisk: r2(cost),
        /** Won if the team wins every game it is in. */
        ifTeamWins: r2(mine.reduce((a, p) => a + p.contracts, 0) - cost),
      };
    })
    .sort((a, b) => b.atRisk - a.atRisk || a.teamKey.localeCompare(b.teamKey));
}
