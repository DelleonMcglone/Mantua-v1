/**
 * Task 024 — portfolio risk with and without correlation. The open
 * positions are simulated as a slate (Task 019's simulation, extended):
 * once with games drawn from the correlation model, once independent,
 * so the two can be compared. Reported for each: expected P&L, the
 * probability of a loss, the bad-week percentile, the worst case and the
 * expected loss beyond the percentile, with each game's part of the bad
 * weeks. The weekly risk budget, when the owner has set one, is checked
 * against the correlated bad-week loss.
 *
 * A game with no probability from the model is simulated at the
 * probability its position's price implies, and is listed. Pure.
 */

import type { SlateGame, SlatePosition } from "../scenarios/slate-pnl.ts";
import { slateRisk } from "../scenarios/slate-risk.ts";
import { homeRho, INDEPENDENT, type CorrelationModel, type GameMeta } from "./correlation-model.ts";
import type { ExposureSettings } from "./settings.ts";
import { r2, type ExposurePosition } from "./types.ts";

export interface RiskContext {
  model: CorrelationModel | null;
  /** Each game's home team, away team and week. */
  games: ReadonlyMap<string, GameMeta>;
  /** Each game's probability that the home team wins. */
  pHome: ReadonlyMap<string, number>;
  settings: ExposureSettings;
  capitalUsd: number;
}

/** The positions and games as the slate simulation takes them. */
export function slateOf(positions: readonly ExposurePosition[], c: RiskContext) {
  const open = positions.filter((p) => !p.pending && p.contracts > 0);
  const slate: SlatePosition[] = open.map((p) => ({
    gameId: p.gameId,
    paysOnHome: p.paysOnHome,
    contracts: p.contracts,
    price: p.cost / p.contracts,
    notRefunded: 0,
  }));
  const implied: string[] = [];
  const games: SlateGame[] = [...new Set(open.map((p) => p.gameId))].map((gameId) => {
    const known = c.pHome.get(gameId);
    if (known !== undefined) return { gameId, pHome: known };
    implied.push(gameId);
    const p = open.find((x) => x.gameId === gameId);
    const price = p ? Math.min(Math.max(p.cost / p.contracts, 0.01), 0.99) : 0.5;
    return { gameId, pHome: p?.paysOnHome ? price : 1 - price };
  });
  return { slate, games, implied };
}

/**
 * @param positions the open positions of one account type
 * @param c the correlation model, the games and the settings
 */
export function portfolioRisk(positions: readonly ExposurePosition[], c: RiskContext) {
  const { slate, games, implied } = slateOf(positions, c);
  const meta = (id: string): GameMeta =>
    c.games.get(id) ?? { gameId: id, home: `home of ${id}`, away: `away of ${id}`, week: id };
  const rho = (a: string, b: string) => homeRho(c.model, meta(a), meta(b));
  const o = { percentile: c.settings.badWeekPercentile };
  const correlated = slateRisk(slate, games, rho, o);
  const independent = slateRisk(slate, games, () => 0, o);
  const budgetUsd =
    c.settings.weeklyRiskBudgetPct === null
      ? null
      : r2(c.settings.weeklyRiskBudgetPct * c.capitalUsd);
  return {
    correlationModel: c.model?.version ?? INDEPENDENT,
    correlated,
    /** The same portfolio with every game independent, for comparison. */
    independent,
    /** How much worse the bad week is with correlation (zero or negative). */
    addedByCorrelation: r2(correlated.expectedShortfall - independent.expectedShortfall),
    weeklyBudget:
      budgetUsd === null
        ? null
        : {
            budgetUsd,
            badWeekLoss: r2(-Math.min(correlated.badWeek, 0)),
            within: -correlated.badWeek <= budgetUsd + 1e-9,
          },
    impliedFromPrice: implied,
  };
}
