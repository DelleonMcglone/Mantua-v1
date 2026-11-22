/**
 * Task 019 — the per-opportunity scenario table: the base case beside
 * every standard scenario, and what follows from them.
 *
 *  - Decision flips: a "positive" base that a scenario turns into another
 *    label, and a recommended size that changes by SIZE_CHANGE or more.
 *  - Break-evens: the price move, and the shift in payout probability, at
 *    which net EV at the minimum order reaches zero (bisection on the
 *    engine itself, so they are the pipeline's own answers).
 *  - Robustness, for a base whose net EV is positive: "robust" when net
 *    EV stays positive under every standard information, price and cost
 *    scenario; "fragile" when a LIKELY one of those flips it, naming it;
 *    "mixed" otherwise. A base that is not positive has no robustness to
 *    lose and says so.
 *  - Waiting: when an information scenario flips the decision, that
 *    information arrives at inactives, before kickoff, and the table says
 *    so. This feeds the later "wait" decision.
 * No EV, cost or sizing is computed here: every number is the engine's.
 */

import { evaluate } from "../ev/evaluate.ts";
import { SEARCH_DRAWS } from "../liquidity/ev-liquidity.ts";
import type { PortfolioState } from "../sizing/portfolio.ts";
import type { SettingsVersion } from "../sizing/settings.ts";
import { applyOverrides, type ScenarioContext } from "./apply.ts";
import { BASE, runScenario, type ScenarioResult } from "./engine.ts";
import type { standardScenarios, StandardScenario } from "./standard.ts";

/** A recommended size that changes by this share of the base size, or more, is a flip. */
export const SIZE_CHANGE = 0.5;
const ROBUSTNESS_KINDS = ["information", "price", "cost"] as const;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/** The contract's minimum order, from its Task 013 spec. */
function opportunityMinOrder(ctx: ScenarioContext): number {
  const m = ctx.inputs.spec?.spec.trading.minOrderSize;
  return m?.status === "known" ? m.value : 1;
}

/** Whether the contract's outcome is the home team winning. */
function paysOnHome(ctx: ScenarioContext): boolean {
  const id = ctx.inputs.spec?.spec.identity;
  return id?.outcome?.kind === "winner" && id.outcome.teamKey === id.homeTeamKey;
}

/** The root of a falling function on [lo, hi] by bisection; null when it has no sign change there. */
function root(f: (x: number) => number | null, lo: number, hi: number): number | null {
  const [a, b] = [f(lo), f(hi)];
  if (a === null || b === null || a <= 0 || b >= 0) return null;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    const m = f(mid);
    if (m === null || m <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * @param ctx the scenario context
 * @param set the standard scenarios (`standardScenarios`)
 * @param pf the portfolio state
 * @param v the risk settings version in force at as_of
 */
export function scenarioTable(
  ctx: ScenarioContext,
  set: ReturnType<typeof standardScenarios>,
  pf: PortfolioState,
  v: SettingsVersion,
) {
  const base = runScenario(ctx, BASE, pf, v);
  const rows = set.run.map((s) => ({ s, r: runScenario(ctx, s, pf, v) }));
  const positive = (r: ScenarioResult) => r.netEvPerContract !== null && r.netEvPerContract > 0;
  const flips = rows.flatMap(({ s, r }) => {
    if (s.kind === "contract") return [];
    const label =
      base.label === "positive" && r.label !== "positive" ? `label: positive → ${r.label}` : null;
    const change =
      base.recommendedContracts > 0
        ? Math.abs(r.recommendedContracts - base.recommendedContracts) / base.recommendedContracts
        : 0;
    const size =
      change >= SIZE_CHANGE
        ? `size: ${String(base.recommendedContracts)} → ${String(r.recommendedContracts)} contracts`
        : null;
    return label || size
      ? [
          {
            scenario: s.id,
            kind: s.kind,
            likely: s.likely,
            what: [label, size].filter((w): w is string => w !== null),
          },
        ]
      : [];
  });
  // break-evens read net EV at the minimum order straight from the pipeline on the overridden inputs
  const minOrder = opportunityMinOrder(ctx);
  const at = (o: StandardScenario["overrides"]) =>
    evaluate({ ...applyOverrides(ctx, o), size: minOrder, draws: SEARCH_DRAWS });
  const net = (o: StandardScenario["overrides"]) => {
    const r = at(o);
    return r.evaluable ? (r.netEv ?? r.ev).perContract : null;
  };
  const priceMove = positive(base) ? root((c) => net({ price_shift_cents: c }), 0, 50) : null;
  const logit = positive(base) ? root((z) => net({ p_home_logit_shift: -z }), 0, 5) : null;
  const moved = logit === null ? null : at({ p_home_logit_shift: -logit });
  const shifted = moved?.evaluable ? moved.payout.probability : null;
  const judged = rows.filter(({ s }) => (ROBUSTNESS_KINDS as readonly string[]).includes(s.kind));
  const broken = judged.filter(({ r }) => !positive(r));
  const likely = broken.find(({ s }) => s.likely);
  const robustness = !positive(base)
    ? { label: "not applicable" as const, why: "the base case's net EV is not positive" }
    : broken.length === 0
      ? {
          label: "robust" as const,
          why: `net EV stays positive under all ${String(judged.length)} standard information, price and cost scenarios`,
        }
      : likely
        ? {
            label: "fragile" as const,
            why: `a likely scenario flips it: ${likely.s.id} (${likely.s.note})`,
          }
        : {
            label: "mixed" as const,
            why: `net EV is not positive under: ${broken.map(({ s }) => s.id).join(", ")}`,
          };
  const infoFlip = flips.find((f) => f.kind === "information");
  return {
    contractId: ctx.inputs.contractId,
    gameId: ctx.inputs.game.gameId,
    /** Whether the contract pays on the home team, and the model's P(home): the slate P&L's inputs. */
    paysOnHome: paysOnHome(ctx),
    pHome: ctx.inputs.probability?.pHome ?? null,
    baseAsOf: ctx.inputs.asOf,
    base,
    rows: rows.map(({ s, r }) => ({
      id: s.id,
      kind: s.kind,
      likely: s.likely,
      note: s.note,
      ...r,
    })),
    skipped: set.skipped,
    flips,
    breakEven: {
      priceMoveCents: priceMove === null ? null : r4(priceMove),
      payoutProbability: shifted,
      probabilityShift:
        shifted === null || base.payoutProbability === null
          ? null
          : r4(shifted - base.payoutProbability),
    },
    robustness,
    wait: infoFlip
      ? `${infoFlip.scenario} would change the decision, and that information arrives at inactives (kickoff − 90 min): waiting resolves it`
      : null,
  };
}
