/**
 * Track A3 — settle a market only under the terms it opened with.
 *
 * Pure: given a pass's plan and the recorded snapshots of its markets,
 * drops every submission of a game where any market's terms changed since
 * it opened (`checkRuleSnapshot`), and says why. A whole game is held, not
 * one of its markets, so a game never settles half under each version.
 * Freezes are untouched: closing on the final or the backstop does not
 * depend on settlement terms.
 */
import type { HeldEvent, ResolutionPlan } from "../sports/resolution.ts";
import { checkRuleSnapshot, type RuleSnapshot } from "./rulebook.ts";

export interface RuleGateResult {
  plan: ResolutionPlan;
  held: (HeldEvent & { marketId: string })[];
  /** Submissions whose market has no snapshot (created before 0080). */
  legacy: number;
}

export function gateByRuleSnapshots(
  plan: ResolutionPlan,
  snapshots: ReadonlyMap<string, RuleSnapshot>,
): RuleGateResult {
  const held: RuleGateResult["held"] = [];
  const blockedEvents = new Set<string>();
  let legacy = 0;
  for (const s of plan.submissions) {
    const check = checkRuleSnapshot(snapshots.get(s.marketId.toLowerCase()) ?? null);
    if (!check.ok) {
      held.push({ providerEventId: s.providerEventId, marketId: s.marketId, reason: check.reason });
      blockedEvents.add(s.providerEventId);
    } else if (check.legacy) {
      legacy += 1;
    }
  }
  if (blockedEvents.size === 0) return { plan, held, legacy };
  return {
    plan: {
      ...plan,
      submissions: plan.submissions.filter((s) => !blockedEvents.has(s.providerEventId)),
      held: [
        ...plan.held,
        ...[...blockedEvents].map((providerEventId) => ({
          providerEventId,
          reason: "settlement terms changed since a market of this game opened; needs review",
        })),
      ],
    },
    held,
    legacy,
  };
}
