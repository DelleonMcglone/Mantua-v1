/**
 * Task 007 — the weekly prospective report, the pure part. For every
 * recorded (model, frozen version, decision time) with scored games: the
 * model against the market at the decision time (Odds API consensus, the
 * latest snapshot at or before it) and against the close, the encompassing
 * coefficient on the decision-time market, and closing line value with
 * both lines from the same source (decision-time consensus → last
 * consensus before kickoff). Each test carries its pre-registered target
 * (docs/evaluation-plan-007.md §8) and stays "interim" below it. Versions
 * that are not the frozen ones are listed apart, never pooled. Pure.
 */

import type { LiveGroup } from "../calibration/live.ts";
import { clvTest, type Clv } from "./clv.ts";
import { pairedVsMarket, type Gain, type Opts } from "./combination.ts";
import { encompassing, type Encompassing, type MarketRow } from "./encompassing.ts";

/**
 * Games per decision time each test needs before it may conclude (the plan's
 * power targets). The outcome target was 1,385 until 2026-12-16, when the
 * owner raised it to 1,470 for games grouped by week (D-184, EXP-031).
 */
export const TARGETS = { outcome: 1470, marketMoreReliable: 849, clv: 300 } as const;

export interface ProspectiveLine {
  model: string;
  version: string;
  decision: string;
  frozen: boolean;
  scored: number;
  withDecisionMarket: number;
  excluded: LiveGroup["excluded"];
  pairedVsDecision: Gain | null;
  pairedVsClose: Gain | null;
  encompassing: Encompassing | null;
  clv: Clv | null;
  status: { outcome: string; marketMoreReliable: string; clv: string };
}

const status = (n: number, target: number) =>
  n >= target ? `powered (${String(n)})` : `interim (${String(n)} of ${String(target)})`;

/**
 * @param decisionMarket game id → consensus at the group's decision time
 * @param consensusClose game id → last consensus before kickoff (same source)
 * @param frozen "model@version" keys of the pre-registered frozen versions
 */
export function prospectiveLines(
  groups: readonly LiveGroup[],
  decisionMarket: (g: LiveGroup) => ReadonlyMap<string, number>,
  consensusClose: (g: LiveGroup) => ReadonlyMap<string, number>,
  frozen: ReadonlySet<string>,
  opts: Opts,
): ProspectiveLine[] {
  return groups.map((g) => {
    const dm = decisionMarket(g);
    const cc = consensusClose(g);
    const atDecision: MarketRow[] = g.rows.flatMap((r) => {
      const m = dm.get(r.gameId);
      return m === undefined
        ? []
        : [{ gameId: r.gameId, season: r.season, y: r.y, market: m, model: r.p }];
    });
    const atClose: MarketRow[] = g.rows.flatMap((r) =>
      r.pMarket === null
        ? []
        : [{ gameId: r.gameId, season: r.season, y: r.y, market: r.pMarket, model: r.p }],
    );
    const clvRows = g.rows.flatMap((r) => {
      const d = dm.get(r.gameId);
      const c = cc.get(r.gameId);
      return d === undefined || c === undefined ? [] : [{ pModel: r.p, pDecision: d, pClose: c }];
    });
    return {
      model: g.model,
      version: g.modelVersion,
      decision: g.decision,
      frozen: frozen.has(`${g.model}@${g.modelVersion}`),
      scored: g.rows.length,
      withDecisionMarket: atDecision.length,
      excluded: g.excluded,
      pairedVsDecision: atDecision.length > 1 ? pairedVsMarket(atDecision, opts) : null,
      pairedVsClose: atClose.length > 1 ? pairedVsMarket(atClose, opts) : null,
      encompassing: encompassing(atDecision),
      clv: clvTest(clvRows),
      status: {
        outcome: status(atDecision.length, TARGETS.outcome),
        marketMoreReliable: status(atDecision.length, TARGETS.marketMoreReliable),
        clv: status(clvRows.length, TARGETS.clv),
      },
    };
  });
}
