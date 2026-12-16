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
 * Each position pays what its own contract pays (Task 013's payout
 * probability for its spec, side and tie, overtime and void rules). A
 * position with no spec in force, or on a game with no probability from
 * the model, is valued at its price, and its game is listed. Corrected
 * 2026-11-23 (Task 029 finding F4-1): positions were settled with the raw
 * consensus P(home) and ties left out. Pure.
 */

import type { PayoutRule } from "../scenarios/position-payout.ts";
import {
  pricedPositions,
  type SlateGame,
  type SlatePosition,
} from "../scenarios/slate-outcomes.ts";
import { slateRisk } from "../scenarios/slate-risk.ts";
import {
  CORRELATION_MODEL_LEAGUE,
  INDEPENDENT,
  leagueHomeRho,
  type CorrelationModel,
  type GameMeta,
} from "./correlation-model.ts";
import type { ExposureSettings } from "./settings.ts";
import { r2, type ExposurePosition } from "./types.ts";

export interface RiskContext {
  model: CorrelationModel | null;
  /** Each game's home team, away team and week. */
  games: ReadonlyMap<string, GameMeta>;
  /** Each game's two-way P(home | decided): only ever turned into payout regions. */
  pHome: ReadonlyMap<string, number>;
  /** Each held contract's spec and season type, by contract id. */
  rules: ReadonlyMap<string, PayoutRule>;
  settings: ExposureSettings;
  capitalUsd: number;
}

/**
 * The rules a position settles by: its own contract's, else (a NO side,
 * held as the other outcome token) a rule on its game for its team.
 */
export function ruleFor(rules: ReadonlyMap<string, PayoutRule>, p: ExposurePosition) {
  const pays = (r: PayoutRule) => {
    const o = r.spec.identity.outcome;
    return o?.kind === "winner" && o.teamKey === p.teamKey;
  };
  const own = rules.get(p.contractId);
  if (own && pays(own)) return own;
  return (
    [...rules.values()].find((r) => r.spec.identity.canonicalGameId === p.gameId && pays(r)) ?? null
  );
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
    rule: ruleFor(c.rules, p),
  }));
  const games: SlateGame[] = [...new Set(open.map((p) => p.gameId))].map((gameId) => ({
    gameId,
    pHome: c.pHome.get(gameId) ?? null,
  }));
  const implied = [...new Set(pricedPositions(slate, games).map((x) => x.gameId))];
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
  const models = new Map([[CORRELATION_MODEL_LEAGUE, c.model]]);
  const rho = (a: string, b: string) => leagueHomeRho(models, meta(a), meta(b));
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
    /** Games with a position valued at its price: no spec in force, or no probability. */
    impliedFromPrice: implied,
  };
}
