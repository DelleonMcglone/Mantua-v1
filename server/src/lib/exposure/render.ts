/**
 * Task 024 — the exposure report as markdown. One section per account
 * type, headed with the type, the as_of time and the correlation model
 * version. Risk is shown with correlation and without, side by side.
 * Alerts come first. Nothing in it is an instruction: no order is placed
 * and nothing is rebalanced. Pure.
 */

import type { getExposure, getPortfolioRisk } from "./get-exposure.ts";

export interface TypeReport {
  exposure: Awaited<ReturnType<typeof getExposure>>;
  risk: Awaited<ReturnType<typeof getPortfolioRisk>>;
  /** The snapshot stored by this run, if any. */
  snapshot: string | null;
}
const n = (x: number | string | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const pct = (x: number): string => `${String(Math.round(x * 1000) / 10)}%`;

/** @param r one account type's exposure and risk */
export function renderType(r: TypeReport): string[] {
  const { exposure: e, risk: k } = r;
  const label = e.accountType.toUpperCase();
  const c = e.capital;
  const shares = (title: string, rows: { name: string; capital: number; share: number }[]) =>
    `${title}: ${rows.map((x) => `${x.name} ${pct(x.share)} (${n(x.capital)})`).join(", ") || "none"}.`;
  const risk = (name: string, x: typeof k.correlated) =>
    `| ${name} | ${n(x.expectedPnl)} | ${pct(x.probabilityOfLoss)} | ${n(x.badWeek)} | ${n(x.expectedShortfall)} | ${n(x.worstCase)} |`;
  return [
    `## ${label} accounts`,
    "",
    `As of ${new Date(e.asOf).toISOString()}. Correlation model: ${n(e.correlationModel)}. ${String(e.accounts)} account(s).${r.snapshot ? ` Snapshot stored: ${r.snapshot}.` : ""}`,
    "",
    ...(e.alerts.length
      ? [
          "### Alerts",
          "",
          ...e.alerts.map(
            (a) =>
              `- **${a.severity}** — ${a.title}. ${a.detail} Positions: ${a.contracts.map((x) => x.slice(0, 12)).join(", ") || "none"}.`,
          ),
          "",
        ]
      : ["No exposure alert.", ""]),
    `### ${label} capital`,
    "",
    `Equity ${n(c.equity)}; cash ${n(c.cash)}; in open positions ${n(c.inPositionsAtCost)} at cost and ${n(c.inPositionsAtExit)} at exit value; pending settlement ${n(c.pendingSettlement)}; available ${n(c.available)}.${c.inArchivedAccounts > 0 ? ` Archived accounts hold ${n(c.inArchivedAccounts)} of the open and pending positions at cost: they count against the limits and are not in equity.` : ""}`,
    ...(c.stale.length ? [`Marks that are not current: ${c.stale.join(", ")}.`] : []),
    ...(e.unconverted.length
      ? [`Counted in their own currency (no dollar rate): ${e.unconverted.join(", ")}.`]
      : []),
    "",
    `### ${label} limits (Task 018 settings version ${n(e.limits.settingsVersion)})`,
    "",
    ...(e.limits.use.length
      ? [
          "| Limit | Applies to | Used | Limit | Remaining | Share | Status |",
          "| --- | --- | --- | --- | --- | --- | --- |",
          ...[...e.limits.use]
            .sort((a, b) => b.usedShare - a.usedShare)
            .slice(0, 12)
            .map(
              (l) =>
                `| ${l.limit} | ${l.scope} | ${n(l.usedUsd)} | ${n(l.limitUsd)} | ${n(l.remainingUsd)} | ${pct(l.usedShare)} | ${l.status} |`,
            ),
        ]
      : ["No limit is in use."]),
    "",
    `### ${label} exposure`,
    "",
    ...(e.exposure.byGameOutcome.length
      ? [
          "| Game | Week | Positions | Cost | Home wins | Away wins | Tie | Void | Largest loss |",
          "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
          ...e.exposure.byGameOutcome.map(
            (g) =>
              `| ${g.gameId} | ${g.week} | ${String(g.positions)} | ${n(g.cost)} | ${n(g.pnl.home)} | ${n(g.pnl.away)} | ${n(g.pnl.tie)} | ${n(g.pnl.void)} | ${n(g.maxLoss)} |`,
          ),
          "",
          `By team: ${e.exposure.byTeam.map((t) => `${t.teamKey} ${n(t.atRisk)} at risk over ${String(t.games)} game(s)`).join("; ")}.`,
        ]
      : ["No open position."]),
    shares("By factor", e.exposure.byFactor),
    shares("By signal", e.exposure.bySignal),
    shares("By venue", e.exposure.byVenue),
    shares("By settlement source", e.exposure.bySettlementSource),
    "",
    `Concentration: largest game ${n(e.concentration.largest)} at ${pct(e.concentration.largestShare)}; top five ${pct(e.concentration.top5Share)}; HHI ${n(e.concentration.hhi)}; effective number of independent bets ${n(e.concentration.effectiveBets)} with correlation, ${n(e.concentration.effectiveBetsIndependent)} without.`,
    "",
    `### ${label} portfolio risk`,
    "",
    "| Version | Expected P&L | Probability of loss | Bad week | Expected loss beyond it | Worst case |",
    "| --- | --- | --- | --- | --- | --- |",
    risk(`With correlation (model ${n(k.correlationModel)})`, k.correlated),
    risk("Independent, for comparison", k.independent),
    "",
    `Correlation adds ${n(k.addedByCorrelation)} to the expected loss in bad weeks. ${k.weeklyBudget ? `Weekly risk budget ${n(k.weeklyBudget.budgetUsd)}: bad-week loss ${n(k.weeklyBudget.badWeekLoss)}, ${k.weeklyBudget.within ? "within it" : "OVER it"}.` : "No weekly risk budget is set."}`,
    ...(k.correlated.contributions.length
      ? [
          `Games adding most to bad weeks: ${k.correlated.contributions
            .slice(0, 5)
            .map((x) => `${x.gameId} (${n(x.inBadWeeks)})`)
            .join(", ")}.`,
        ]
      : []),
    ...(k.impliedFromPrice.length
      ? [
          `Simulated at the probability their price implies (no model probability): ${k.impliedFromPrice.join(", ")}.`,
        ]
      : []),
    "",
  ];
}

/** @param at unix ms @param types paper and live, kept apart */
export function renderExposure(at: number, types: readonly TypeReport[]): string {
  return [
    `# Capital allocation and exposure — ${new Date(at).toISOString()}`,
    "",
    "Read-only: this reports and checks. No order is placed and nothing is rebalanced. Paper and live are reported separately and never added together.",
    "",
    ...types.flatMap(renderType),
  ].join("\n");
}
