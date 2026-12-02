/**
 * Task 028 — reshaping three module outputs into the source snapshot:
 * Task 016's cost components by name, Task 024's check_exposure rows for
 * this game and team, and Task 026's risk status as plain statements.
 * Fields are picked and renamed; nothing is calculated. Pure.
 */

import type { CostResult } from "../costs/types.ts";
import type { ExposureCheck } from "../exposure/check.ts";
import type { RiskStatus } from "../risk/status.ts";
import type { SourceSnapshot } from "./sources.ts";

/** @param c Task 016's costs at the chosen size */
export function costsPart(c: CostResult | null): SourceSnapshot["costs"] {
  if (!c?.available)
    return {
      available: false,
      reason: c ? c.reason : "no cost estimate",
      fees: null,
      spread: null,
      impact: null,
      delay: null,
      totalUsd: null,
      hurdlePerContract: null,
      includes: [],
    };
  const usd = (name: string) => c.components.find((x) => x.name === name)?.usd ?? null;
  return {
    available: true,
    reason: null,
    fees: usd("fees"),
    spread: usd("spread"),
    impact: usd("impact"),
    delay: usd("delay"),
    totalUsd: c.totalUsd,
    hurdlePerContract: c.subtractPerContract,
    includes: c.includes,
  };
}

/**
 * @param x Task 024's check at the chosen size
 * @param gameId the game
 * @param teamKey the team the contract pays on
 */
export function exposurePart(
  x: ExposureCheck | null,
  gameId: string,
  teamKey: string,
): SourceSnapshot["exposure"] {
  if (!x) return null;
  const row = (limit: string, scope: string) => {
    const r = x.limits.find((l) => l.limit === limit && l.scope === scope);
    return r
      ? {
          limit: r.limit,
          scope: r.scope,
          limitUsd: r.limitUsd,
          usedBefore: r.usedBefore,
          usedAfter: r.usedAfter,
          status: r.status,
        }
      : null;
  };
  return {
    game: row("maximum per game", gameId),
    team: row("maximum per team", teamKey),
    badWeekBefore: x.badWeek.before,
    badWeekAfter: x.badWeek.after,
    badWeekChange: x.badWeek.change,
    concentrationBefore: x.concentration.before.effectiveBets,
    concentrationAfter: x.concentration.after.effectiveBets,
    availableBefore: x.capital.availableBefore,
    availableAfter: x.capital.availableAfter,
    breaches: x.reasons,
    warnings: x.warnings.map((w) => `${w.limit} (${w.scope})`),
  };
}

/** @param r Task 026's risk status for the paper accounts */
export function riskPart(r: RiskStatus | null): SourceSnapshot["riskStatus"] {
  if (!r) return null;
  const line = (l: RiskStatus["breaches"][number]) =>
    `${l.limit} (${l.scope}): ${String(l.usedUsd)} of ${String(l.limitUsd)} dollars`;
  const keyed = r.limits.filter((l) => l.limit.includes("factor") || l.limit.includes("signal"));
  return {
    responses: r.responses.map((x) => `${x.response}: ${x.because}`),
    breaches: r.breaches.map(line),
    warnings: r.warnings.map(line),
    drawdownPct: r.drawdown.currentPct,
    factorSignalNote:
      keyed.length === 0
        ? "No factor or signal limit is set, and no approved signal is in use (D-163): the trade adds no factor or signal exposure."
        : `Factor and signal limits in use: ${keyed.map(line).join("; ")}.`,
  };
}
