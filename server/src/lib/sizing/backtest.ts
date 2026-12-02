/**
 * Task 018 — the sizing backtest: a SIMULATION of sizing rules on settled
 * opportunities, out of sample (never the vault), each with its stored
 * book and the fees of its time through Tasks 014–017.
 *
 * Rules: a flat stake (FLAT_STAKE_PCT of starting capital per bet) and
 * fractional Kelly at KELLY_FRACTIONS, all under the same caps. Slates are
 * played in time order from the paper capital; each slate is sized with
 * `sizeSlate` on the capital then held, and settles before the next (a
 * documented simplification: no position carries across slates).
 *
 * Per rule: total return, growth rate (mean log return per slate), maximum
 * drawdown, longest losing streak, volatility of slate returns, how often
 * a cap decided the size, and — by resampling seasons with a fixed seed
 * (slates, when there is one season) — the chance of ending below
 * 1 − LOSS_THRESHOLD of starting capital and the return's 95% interval.
 * Pure.
 */

import { seededRandom } from "../calibration/random.ts";
import { paperPortfolio } from "./portfolio.ts";
import type { SettingsVersion } from "./settings.ts";
import { sizeSlate } from "./slate.ts";
import type { Opportunity, Quote } from "./types.ts";

export const KELLY_FRACTIONS = [0.1, 0.25, 0.5] as const;
export const FLAT_STAKE_PCT = 0.01;
export const LOSS_THRESHOLD = 0.2;
export const BACKTEST_SEED = 20261122;
export const RESAMPLES = 2000;

export interface BacktestItem {
  opp: Opportunity;
  season: number;
  /** What the contract paid per contract: 1, 0 or 0.5; ignored when it voided. */
  payout: number;
  voided: boolean;
}
export interface Rule {
  name: string;
  kellyFraction: number | null;
}
export const RULES: Rule[] = [
  { name: "flat stake", kellyFraction: null },
  ...KELLY_FRACTIONS.map((f) => ({ name: `Kelly × ${String(f)}`, kellyFraction: f })),
];

const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;

/**
 * What one contract made once it settled, unrounded: its payout less the
 * net effective price; a void refunds the price and keeps the fees. Task
 * 026's forward simulation uses it directly (fix F3-1, 2026-11-23).
 * @param q the quote the position was bought at
 * @param payout what one contract paid (1, 0 or 0.5); ignored on a void
 * @param voided whether the contract voided
 */
export const settlePerContract = (
  q: Pick<Quote, "price" | "notRefunded">,
  payout: number,
  voided: boolean,
): number => (voided ? -q.notRefunded : payout - q.price);

/**
 * What a position made once its contract settled, in cents:
 * `settlePerContract` times the contracts. Task 019's contract scenarios
 * use the same function.
 * @param q the quote the position was bought at
 * @param contracts the position's size
 * @param payout what one contract paid (1, 0 or 0.5); ignored on a void
 * @param voided whether the contract voided
 */
export const settlePnl = (
  q: Pick<Quote, "price" | "notRefunded">,
  contracts: number,
  payout: number,
  voided: boolean,
): number => Math.round(settlePerContract(q, payout, voided) * contracts * 100) / 100;

/** One rule over the items: the slate returns (as shares of capital then held) and the bet outcomes. */
function play(items: readonly BacktestItem[], base: SettingsVersion, rule: Rule, capital0: number) {
  const v: SettingsVersion = {
    ...base,
    settings: {
      ...base.settings,
      mode: "sized",
      kellyFraction: rule.kellyFraction ?? base.settings.kellyFraction,
    },
  };
  const times = [...new Set(items.map((i) => i.opp.asOf))].sort((a, b) => a - b);
  let capital = capital0;
  const slates: { season: number; ret: number }[] = [];
  const bets: number[] = [];
  let capped = 0;
  for (const t of times) {
    const mine = items.filter((i) => i.opp.asOf === t);
    const flat = rule.kellyFraction === null ? FLAT_STAKE_PCT * capital0 : undefined;
    const sized = sizeSlate(
      mine.map((i) => i.opp),
      paperPortfolio(capital),
      v,
      flat,
    ).sized;
    let pnl = 0;
    for (const s of sized) {
      const it = mine.find((i) => i.opp.contractId === s.contractId && i.opp.side === s.side);
      const q = it?.opp.at(s.contracts);
      if (!it || !q) continue;
      const won = settlePnl(q, s.contracts, it.payout, it.voided);
      pnl += won;
      bets.push(won);
      if (!/^(sized by fractional Kelly|flat stake)/.test(s.bindingLimit)) capped += 1;
    }
    if (sized.length > 0)
      slates.push({ season: mine.at(0)?.season ?? 0, ret: capital > 0 ? pnl / capital : 0 });
    capital = Math.max(capital + pnl, 0);
  }
  return { slates, bets, capped, final: capital };
}

/** Path statistics of a sequence of slate returns. */
function path(rets: readonly number[]) {
  let w = 1;
  let peak = 1;
  let dd = 0;
  for (const r of rets) {
    w *= 1 + r;
    peak = Math.max(peak, w);
    dd = Math.max(dd, peak > 0 ? 1 - w / peak : 0);
  }
  return { total: w - 1, maxDrawdown: dd };
}

/**
 * @param items settled opportunities, out of sample
 * @param base the settings whose caps every rule shares
 * @param capital0 starting (paper) capital
 * @returns one row per rule; all figures are simulations
 */
export function sizingBacktest(
  items: readonly BacktestItem[],
  base: SettingsVersion,
  capital0: number,
) {
  const seasons = [...new Set(items.map((i) => i.season))];
  return RULES.map((rule, k) => {
    const p = play(items, base, rule, capital0);
    const rets = p.slates.map((s) => s.ret);
    const whole = path(rets);
    const mean = rets.length ? rets.reduce((a, r) => a + r, 0) / rets.length : 0;
    let streak = 0;
    let longest = 0;
    for (const b of p.bets) {
      streak = b < 0 ? streak + 1 : 0;
      longest = Math.max(longest, streak);
    }
    // resample seasons (slates within one season) with replacement, fixed seed
    const rand = seededRandom(BACKTEST_SEED + k);
    const units =
      seasons.length > 1
        ? seasons.map((s) => p.slates.filter((x) => x.season === s).map((x) => x.ret))
        : rets.map((r) => [r]);
    const totals: number[] = [];
    for (let b = 0; b < RESAMPLES && units.length > 0; b++)
      totals.push(path(units.flatMap(() => units[Math.floor(rand() * units.length)] ?? [])).total);
    totals.sort((a, b) => a - b);
    const at = (q: number) =>
      totals.at(Math.min(Math.floor(q * totals.length), totals.length - 1)) ?? 0;
    return {
      rule: rule.name,
      kellyFraction: rule.kellyFraction,
      simulation: true as const,
      bets: p.bets.length,
      slates: rets.length,
      totalReturn: r4(whole.total),
      totalReturnCi: totals.length ? ([r4(at(0.025)), r4(at(0.975))] as [number, number]) : null,
      growthRate: rets.length
        ? r4(rets.reduce((a, r) => a + Math.log(Math.max(1 + r, 1e-9)), 0) / rets.length)
        : 0,
      maxDrawdown: r4(whole.maxDrawdown),
      longestLosingStreak: longest,
      volatility: rets.length
        ? r4(Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length))
        : 0,
      probabilityBelowLossThreshold: totals.length
        ? r4(totals.filter((t) => t < -LOSS_THRESHOLD).length / totals.length)
        : null,
      capsBindingShare: p.bets.length ? r4(p.capped / p.bets.length) : null,
      resampledBy: seasons.length > 1 ? "season" : "slate",
    };
  });
}

/**
 * The default: among Kelly fractions whose return is inside the best
 * one's 95% interval, the one least likely to fall below the loss
 * threshold, then the smaller drawdown, then the smaller fraction. If no
 * rule placed a bet, or none made money, the default is no trades.
 * @param rows `sizingBacktest` rows
 */
export function chooseDefault(rows: ReturnType<typeof sizingBacktest>) {
  const kelly = rows.filter((r) => r.kellyFraction !== null);
  if (rows.every((r) => r.bets === 0))
    return {
      mode: "no_trades" as const,
      kellyFraction: null,
      why: "No rule placed a bet: nothing in the current signal set is sizeable (no approved signal with a positive label), so no rule makes money after costs.",
    };
  const best = [...kelly].sort((a, b) => b.totalReturn - a.totalReturn).at(0);
  if (!best || rows.every((r) => r.totalReturn <= 0))
    return {
      mode: "no_trades" as const,
      kellyFraction: null,
      why: "No rule made money after costs in the simulation.",
    };
  const lo = best.totalReturnCi?.[0] ?? best.totalReturn;
  const pick = kelly
    .filter((r) => r.totalReturn > 0 && r.totalReturn >= lo)
    .sort(
      (a, b) =>
        (a.probabilityBelowLossThreshold ?? 1) - (b.probabilityBelowLossThreshold ?? 1) ||
        a.maxDrawdown - b.maxDrawdown ||
        (a.kellyFraction ?? 1) - (b.kellyFraction ?? 1),
    )
    .at(0);
  return {
    mode: "sized" as const,
    kellyFraction: pick?.kellyFraction ?? null,
    why: `Among Kelly fractions whose simulated return is inside the best one's 95% interval, ${pick?.rule ?? ""} has the lowest chance of falling ${String(LOSS_THRESHOLD * 100)}% below starting capital.`,
  };
}
