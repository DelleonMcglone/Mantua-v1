/**
 * Track C4 — supplementary return diagnostics. Each is a different lens
 * on numbers EV already gives; none feeds a decision, a size or a grade,
 * and every output is labelled `supplementary`.
 *
 *   annualized equivalent   (1 + r)^(365 / days) − 1: the same 3% return is
 *                           43.3% a year over 30 days and 3.7% over 300.
 *                           It assumes the money could be redeployed at
 *                           the same return, which is rarely true.
 *   capital lock-up         dollar-days a portfolio ties up, and the
 *                           stake-weighted days to settlement.
 *   win rate vs payoff      a high win rate says nothing alone: winning 95%
 *                           of the time at +1 while losing 19 the other 5%
 *                           makes nothing. Reported with the break-even win
 *                           rate, expectancy and the skew of the results.
 *
 * Pure.
 */

export const SUPPLEMENTARY = "supplementary" as const;

/**
 * @param r return per dollar over the holding period (0.03 = 3%)
 * @param days holding period in days, > 0
 */
export function annualizedEquivalent(r: number, days: number) {
  const value = days > 0 && r > -1 && Number.isFinite(r) ? (1 + r) ** (365 / days) - 1 : null;
  return { label: SUPPLEMENTARY, value };
}

/** @param positions each position's stake and days until its settlement deadline */
export function capitalLockup(positions: readonly { stakeUsd: number; days: number }[]) {
  const live = positions.filter((p) => p.stakeUsd > 0 && p.days >= 0);
  const stake = live.reduce((a, p) => a + p.stakeUsd, 0);
  const dollarDays = live.reduce((a, p) => a + p.stakeUsd * p.days, 0);
  return {
    label: SUPPLEMENTARY,
    positions: live.length,
    stakeUsd: stake,
    dollarDays,
    weightedDays: stake > 0 ? dollarDays / stake : null,
    longestDays: live.length ? Math.max(...live.map((p) => p.days)) : null,
  };
}

/** @param pnl each settled position's profit or loss, in USD (or per unit staked) */
export function payoffProfile(pnl: readonly number[]) {
  const n = pnl.length;
  const wins = pnl.filter((x) => x > 0);
  const losses = pnl.filter((x) => x < 0).map((x) => -x);
  const mean = (xs: readonly number[]) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  const avgWin = mean(wins);
  const avgLoss = mean(losses);
  const m = mean(pnl);
  let skewness: number | null = null;
  if (n >= 3 && m !== null) {
    const m2 = pnl.reduce((a, x) => a + (x - m) ** 2, 0) / n;
    const m3 = pnl.reduce((a, x) => a + (x - m) ** 3, 0) / n;
    skewness = m2 > 0 ? m3 / m2 ** 1.5 : null;
  }
  return {
    label: SUPPLEMENTARY,
    n,
    winRate: n ? wins.length / n : null,
    avgWin,
    avgLoss,
    /** Average win ÷ average loss. */
    payoffRatio: avgWin !== null && avgLoss ? avgWin / avgLoss : null,
    /** The win rate at which this payoff breaks even: avgLoss ÷ (avgWin + avgLoss). */
    breakevenWinRate: avgWin !== null && avgLoss !== null ? avgLoss / (avgWin + avgLoss) : null,
    /** Mean result per position. */
    expectancy: m,
    /** Negative: many small wins and a few large losses. */
    skewness,
  };
}
