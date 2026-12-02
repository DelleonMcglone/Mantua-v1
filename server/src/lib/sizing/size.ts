/**
 * Task 018 — `sizeOne`: the recommended size for one opportunity.
 *
 *  1. Zero first: the settings' mode, the EV label (only "positive", which
 *     already requires an approved signal and evidence), the liquidity
 *     label, the minimum net EV per dollar, and available capital.
 *  2. Kelly from the CONSERVATIVE payout probability (the settings'
 *     percentile of Task 015's distribution), times the Kelly fraction.
 *  3. The price rises with size, so the stake is made consistent with the
 *     price at the proposed size: the largest size the stake at that
 *     size's own price still buys (bisection, at most MAX_ITERATIONS
 *     halvings).
 *  4. Caps in order (`caps.ts`), rounded down to whole contracts; under
 *     the minimum order the size is zero.
 *  5. Net EV is re-read at the final size and must still be positive.
 * Every number comes from the opportunity's `at`; nothing is priced here.
 * Pure.
 */

import { EXPOSURE_BINDING, scaleToFit, type ExposureFit } from "./exposure-fit.ts";
import { capsFor, tightest } from "./caps.ts";
import { kellyStake, probabilityOfLoss } from "./kelly.ts";
import type { PortfolioState } from "./portfolio.ts";
import type { SettingsVersion } from "./settings.ts";
import { NOTE, type Opportunity, type Quote, type SizeResult } from "./types.ts";

export const MAX_ITERATIONS = 40;
const r4 = (x: number): number => Math.round(x * 10_000) / 10_000 + 0;
const r2 = (x: number): number => Math.round(x * 100) / 100 + 0;

/**
 * Contracts the fractional Kelly stake buys, consistent with the price at
 * that size: the largest n for which the stake computed at n's own price
 * still buys n. The stake falls as the price rises, so that n is unique;
 * it is found by bisection (a plain "recompute and repeat" can alternate
 * between a small and a large size when the price climbs steeply).
 */
function kellySize(
  o: Opportunity,
  capital: number,
  v: SettingsVersion,
  pick: (q: Quote) => number,
): number {
  const s = v.settings;
  const buys = (n: number): number | null => {
    const q = o.at(n);
    if (!q) return null;
    const f =
      kellyStake(
        { p: pick(q), c: q.price, pVoid: q.pVoid, notRefunded: q.notRefunded },
        s.maxKellyStake,
      ) * s.kellyFraction;
    return Math.floor((f * capital) / q.price + 1e-9);
  };
  const first = buys(o.minOrder);
  if (first === null || first < o.minOrder) return first ?? 0;
  // sizes past usable depth cannot be evaluated: the search stops there, and capacity caps the result anyway
  let lo = o.minOrder;
  let hi = Math.max(Math.min(first, o.conservativeCapacity), o.minOrder);
  const supported = (n: number) => (buys(n) ?? -1) >= n;
  if (supported(hi)) return hi === first ? first : Math.max(buys(hi) ?? hi, hi);
  for (let k = 0; k < MAX_ITERATIONS && hi - lo > 1; k++) {
    const mid = Math.floor((lo + hi) / 2);
    if (supported(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * @param o the opportunity
 * @param pf the portfolio at as_of
 * @param v the settings version in force at as_of
 * @param flatStakeUsd the backtest's flat-stake rule: dollars staked in place of the Kelly stake
 * @param fit Task 024's pre-trade exposure check for a size; when given, a size that fails it is scaled down
 */
export function sizeOne(
  o: Opportunity,
  pf: PortfolioState,
  v: SettingsVersion,
  flatStakeUsd?: number,
  fit?: ExposureFit,
): SizeResult {
  const s = v.settings;
  const sources = { ...o.sources, settingsVersion: v.version };
  const zero = (reason: string, bindingLimit = reason): SizeResult => ({
    contractId: o.contractId,
    side: o.side,
    gameId: o.gameId,
    contracts: 0,
    dollars: 0,
    pctOfCapital: 0,
    reason,
    bindingLimit,
    chain: null,
    risk: null,
    sensitivity: null,
    rankKey: -Infinity,
    sources,
    note: NOTE,
  });
  if (s.mode === "no_trades")
    return zero(`settings version ${String(v.version)} is set to no trades: ${v.reason}`);
  if (s.policyStop) return zero(s.policyStop, "limited by drawdown response");
  const q0 = o.at(o.minOrder);
  if (!q0) return zero("not evaluable at the minimum order");
  if (q0.label !== "positive")
    return zero(`the EV label is "${q0.label}": only "positive" is sized`);
  if (o.liquidityLabel === "not tradeable") return zero("the contract is not tradeable");
  if (o.liquidityLabel === "thin" && !s.allowThin)
    return zero("thin liquidity, and thin contracts are not enabled in the settings");
  if (q0.netEv / q0.price < s.minNetEvPerDollar)
    return zero(
      `net EV per dollar ${String(r4(q0.netEv / q0.price))} is under the minimum of ${String(s.minNetEvPerDollar)}`,
    );
  const capital = pf.capitalUsd();
  if (capital <= 0 || pf.availableUsd() <= 0) return zero("no available capital");
  const pCons = (q: Quote) => (s.conservativePercentile === 10 ? q.p10 : q.p25);
  // the backtest's flat-stake rule replaces the Kelly stake and keeps every other step
  const kelly =
    flatStakeUsd === undefined
      ? kellySize(o, capital, v, pCons)
      : Math.floor(flatStakeUsd / q0.price + 1e-9);
  const priceAt = (n: number) =>
    o.at(Math.max(Math.min(n, o.conservativeCapacity), o.minOrder))?.price ?? q0.price;
  const caps = capsFor(o, priceAt(kelly), pf, s);
  const cap = tightest(caps);
  let size = Math.min(kelly, cap?.contracts ?? kelly);
  let binding =
    cap && cap.contracts < kelly
      ? `limited by ${cap.name} at ${String(cap.contracts)} contracts`
      : flatStakeUsd !== undefined
        ? `flat stake of ${String(flatStakeUsd)} dollars`
        : s.policyResponse
          ? `limited by drawdown response (${s.policyResponse})`
          : `sized by fractional Kelly (${String(s.kellyFraction)} of Kelly at the ${String(s.conservativePercentile)}th-percentile probability)`;
  // never a size whose net EV is not positive: step down until it is
  let q = size >= o.minOrder ? o.at(size) : null;
  for (let k = 0; q && (q.label !== "positive" || q.netEv <= 0) && k < MAX_ITERATIONS; k++) {
    size = Math.floor(size / 2);
    binding = "reduced until net EV at the size is positive";
    q = size >= o.minOrder ? o.at(size) : null;
  }
  // Task 024: scale down until no limit is breached and the correlated risk budget holds
  const fitBound = fit !== undefined && q !== null && size >= o.minOrder && !fit(size);
  if (fitBound) {
    size = scaleToFit(size, o.minOrder, fit);
    binding = EXPOSURE_BINDING;
    q = size >= o.minOrder ? o.at(size) : null;
  }
  const chainOf = (qq: Quote) => {
    const full = kellyStake(
      { p: pCons(qq), c: qq.price, pVoid: qq.pVoid, notRefunded: qq.notRefunded },
      s.maxKellyStake,
    );
    return {
      conservativeProbability: pCons(qq),
      centralProbability: qq.pCentral,
      price: qq.price,
      fullKelly: r4(full),
      fractionalKelly: r4(full * s.kellyFraction),
      kellyContracts: kelly,
      caps,
    };
  };
  if (!q || q.label !== "positive" || q.netEv <= 0 || size < o.minOrder) {
    const why =
      size < o.minOrder && kelly >= 0
        ? `the size rounds to ${String(Math.max(size, 0))} contracts, under the minimum order of ${String(o.minOrder)}`
        : "net EV is not positive at any allowed size";
    return {
      ...zero(
        why,
        fitBound
          ? EXPOSURE_BINDING
          : cap && cap.contracts < o.minOrder
            ? `limited by ${cap.name} at ${String(cap.contracts)} contracts`
            : why,
      ),
      chain: chainOf(q0),
    };
  }
  const also = (pick: (x: Quote) => number) =>
    Math.max(Math.min(kellySize(o, capital, v, pick), cap?.contracts ?? Infinity), 0);
  const dollars = r2(size * q.price);
  return {
    contractId: o.contractId,
    side: o.side,
    gameId: o.gameId,
    contracts: size,
    dollars,
    pctOfCapital: r4(dollars / capital),
    reason: null,
    bindingLimit: binding,
    chain: chainOf(q),
    risk: {
      netEvPerContract: q.netEv,
      netEvInterval: [q.low, q.high],
      netEvUsd: r2(q.netEv * size),
      maxLossUsd: dollars,
      probabilityOfLoss: r4(
        probabilityOfLoss({ p: q.pCentral, pVoid: q.pVoid, notRefunded: q.notRefunded }),
      ),
    },
    sensitivity: {
      atCentralProbability: also((x) => x.pCentral),
      atTenthPercentile: also((x) => x.p10),
    },
    rankKey: r4(q.low / q.price),
    sources,
    note: NOTE,
  };
}
