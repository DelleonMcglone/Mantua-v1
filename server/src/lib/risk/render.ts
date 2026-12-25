/**
 * Task 026 — a portfolio report as markdown: daily, weekly or season,
 * for one account type. It opens with FINAL or INCOMPLETE and the reason;
 * every figure names where it came from (the run, the policy version, the
 * correlation model, the ledger events in the CSV). Realized, unrealized
 * and pending stay apart. Recommendations are proposals for the owner.
 * Pure.
 */

import type { PortfolioReport } from "./report-read.ts";
import { renderExtras } from "./render-extra.ts";

const n = (x: number | string | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const pct = (x: number): string => `${String(Math.round(x * 1000) / 10)}%`;

/** @param r the report's data @param runId where it ran (a workflow run id, or "local") */
export function renderReport(r: PortfolioReport, runId: string): string {
  const label = r.accountType.toUpperCase();
  const k = r.risk;
  const sum = (f: (a: PortfolioReport["pnl"]["accounts"][number]) => number) =>
    Math.round(r.pnl.accounts.reduce((s, a) => s + f(a), 0) * 1e6) / 1e6;
  return [
    `# ${label} portfolio report (${r.kind}) — ${r.period.label}`,
    "",
    r.final
      ? "**FINAL.** Task 023's tie-out and Task 022's reconciliation hold."
      : `**INCOMPLETE.** ${r.incomplete.join("; ") || (r.pnl.accounts.length === 0 ? `no ${r.accountType} account exists` : "")}.`,
    "",
    `As of ${new Date(r.asOf).toISOString()}. Run ${runId}. Risk policy version ${String(k.policyVersion)}; lot method ${r.pnl.lotMethod}; marks ${r.pnl.markMethod}; correlation model ${n(r.exposure.correlationModel)}. Read-only: no order is placed, cancelled or closed.`,
    "",
    "## Equity and P&L",
    "",
    `Equity ${n(sum((a) => a.endCapital))}; cash ${n(r.balances.totals.byCurrency.map((c) => `${String(c.cash)} ${c.currency}`).join(", ") || 0)}; available ${n(r.balances.totals.byCurrency.map((c) => `${String(c.available)} ${c.currency}`).join(", ") || 0)}.`,
    `${r.kind === "daily" ? "The day's" : "The period's"} P&L: realized ${n(sum((a) => a.realized.all.total))}, change in unrealized ${n(sum((a) => a.unrealizedChangeOnExitMarks.total))}, pending settlement ${n(sum((a) => a.pending.total))} (expected, in neither).`,
    ...r.pnl.accounts.map(
      (a) =>
        `- ${a.accountId}: tie-out ${a.tieOut.ok ? "holds" : `fails by ${String(a.tieOut.difference)} (events ${a.tieOut.events.join(", ") || "none identified"})`}${a.reconciled === null ? "" : `; reconciliation ${a.reconciled}`}.`,
    ),
    "",
    "## Open positions",
    "",
    ...(r.open.length
      ? [
          "| Contract | Quantity | Cost basis | Exit value | Mid value | Mark |",
          "| --- | --- | --- | --- | --- | --- |",
          ...r.open.map(
            ({ position: p, mark: m }) =>
              `| ${p.contractId.slice(0, 14)}… | ${n(p.quantity)} | ${n(p.costBasis)} | ${n(m?.current?.exitValue ?? m?.lastGood?.exitValue)} | ${n(m?.current?.midValue ?? m?.lastGood?.midValue)} | ${m?.current ? "current" : m?.lastGood ? `STALE, last good ${new Date(m.lastGood.at).toISOString()}` : "none"} |`,
          ),
        ]
      : ["None."]),
    "",
    "## Exposure and risk",
    "",
    `Largest game ${n(r.exposure.concentration.largest)} at ${pct(r.exposure.concentration.largestShare)}; effective bets ${n(r.exposure.concentration.effectiveBets)}; ${String(r.exposure.alerts.length)} exposure alerts.`,
    `Drawdown ${pct(k.drawdown.currentPct)} (level ${k.drawdown.level === null ? "none" : pct(k.drawdown.level)}); maximum ${pct(-(k.drawdownHistory.max?.depthPct ?? 0))}. Capital floor ${n(k.capitalFloor.floorUsd)}${k.capitalFloor.below ? " — BELOW IT" : ""}.`,
    `Responses on: ${k.responses.map((x) => `${x.response} (${x.because})`).join("; ") || "none"}.`,
    `Warnings ${String(k.warnings.length)}, breaches ${String(k.breaches.length)}${k.breaches.length ? `: ${k.breaches.map((b) => `${b.limit} (${b.scope}): positions ${b.contracts.join(", ") || "none"}`).join("; ")}` : ""}. Breaches are reported, never acted on.`,
    "",
    ...renderExtras(r),
  ].join("\n");
}
