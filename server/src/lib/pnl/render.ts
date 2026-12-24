/**
 * Task 023 — the P&L report as markdown. One section per account type,
 * headed with the type, the lot method and the mark method. A result
 * that is not final says so first, with the reasons. Realized,
 * unrealized and pending are separate columns and are never added into
 * one unlabeled number; the currency effect is its own line. Pure.
 */

import type { fillComparisons } from "./fills-feed.ts";
import type { getPnl } from "./get-pnl.ts";
import { text } from "./dec.ts";
import type { pnlSeries } from "./series-read.ts";

export interface TypeReport {
  result: Awaited<ReturnType<typeof getPnl>>;
  series: Awaited<ReturnType<typeof pnlSeries>>;
  feed: Awaited<ReturnType<typeof fillComparisons>>;
  methods: { accountId: string; lotMethod: string; results: number }[];
}
const n = (x: number | string | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);

/** @param r one account type's P&L, series and execution-cost feed */
export function renderType(r: TypeReport): string[] {
  const { result: p, series: s, feed: f } = r;
  const label = p.accountType.toUpperCase();
  return [
    `## ${label} accounts — ${p.period.label}`,
    "",
    `Lot method: ${p.lotMethod}. Mark method: ${p.markMethod}. Period: ${new Date(p.period.start).toISOString()} to ${new Date(p.period.end).toISOString()}.`,
    "",
    p.final
      ? "**Final:** every account ties out to its balance."
      : `**NOT FINAL.** ${p.notFinalBecause.join("; ") || "no account of this type"}.`,
    "",
    ...(p.accounts.length === 0 ? [`No ${p.accountType} account exists.`, ""] : []),
    ...p.accounts.flatMap((a) => [
      `### ${label} ${a.accountId} (${a.currency})${a.archived ? " — archived (reset)" : ""}`,
      "",
      "| Figure | Trading result | Fees | Execution cost | Total |",
      "| --- | --- | --- | --- | --- |",
      `| Realized: sales | ${n(a.realized.sales.tradingResult)} | ${n(a.realized.sales.fees)} | ${n(a.realized.sales.executionCost)} | ${n(a.realized.sales.total)} |`,
      `| Realized: settlements | ${n(a.realized.settlements.tradingResult)} | ${n(a.realized.settlements.fees)} | ${n(a.realized.settlements.executionCost)} | ${n(a.realized.settlements.total)} |`,
      `| Realized: voids (reported apart) | ${n(a.realized.voids.tradingResult)} | ${n(a.realized.voids.fees)} | ${n(a.realized.voids.executionCost)} | ${n(a.realized.voids.total)} |`,
      `| Realized: account fees | ${n(a.realized.accountFees.tradingResult)} | ${n(a.realized.accountFees.fees)} | ${n(a.realized.accountFees.executionCost)} | ${n(a.realized.accountFees.total)} |`,
      `| **Realized, all** | ${n(a.realized.all.tradingResult)} | ${n(a.realized.all.fees)} | ${n(a.realized.all.executionCost)} | ${n(a.realized.all.total)} |`,
      `| Change in unrealized (exit marks) | ${n(a.unrealizedChangeOnExitMarks.tradingResult)} | ${n(a.unrealizedChangeOnExitMarks.fees)} | ${n(a.unrealizedChangeOnExitMarks.executionCost)} | ${n(a.unrealizedChangeOnExitMarks.total)} |`,
      `| Change in unrealized (mid marks) | ${n(a.unrealizedChangeOnMidMarks.tradingResult)} | ${n(a.unrealizedChangeOnMidMarks.fees)} | ${n(a.unrealizedChangeOnMidMarks.executionCost)} | ${n(a.unrealizedChangeOnMidMarks.total)} |`,
      `| Pending settlement (expected, in neither) | ${n(a.pending.tradingResult)} | ${n(a.pending.fees)} | ${n(a.pending.executionCost)} | ${n(a.pending.total)} |`,
      "",
      `Realized plus change in unrealized (${a.markMethod} marks): ${n(a.total)} ${a.currency}. Fees marked estimated: ${String(a.estimatedFeeEvents.length)}.`,
      ...(a.stale.length + a.unmarked.length
        ? [
            `Stale or missing marks: ${[...a.stale, ...a.unmarked].join(", ")}. Their unrealized figures are not current.`,
          ]
        : []),
      ...(a.pending.unknown.length
        ? [`Pending with no official result yet: ${a.pending.unknown.join(", ")}.`]
        : []),
      "",
      `Tie-out: starting equity ${n(a.startEquity)} + flows ${n(a.flows.net)} (deposits ${n(a.flows.deposits)}, withdrawals ${n(a.flows.withdrawals)}, transfers ${n(a.flows.transfers)}, adjustments ${n(a.flows.adjustments)}) + realized ${n(a.realized.all.total)} + change in unrealized ${n(a.unrealizedChangeOnExitMarks.total)} against ending equity ${n(a.endEquity)}: ${a.tieOut.ok ? "ties out" : `**DOES NOT TIE OUT** by ${n(a.tieOut.difference)}; events involved: ${a.tieOut.events.join(", ") || "none identified"}`}.`,
      ...(a.reconciled === null
        ? []
        : [`Latest reconciliation against the venue: ${a.reconciled}.`]),
      "",
      a.dollars.available
        ? `In dollars: trading P&L ${n(a.dollars.total)}, currency effect ${n(a.dollars.currencyEffect)} (apart from trading P&L), ending equity ${n(a.dollars.endEquity)}, at rates ${n(a.dollars.startRate.usd)} and ${n(a.dollars.endRate.usd)} (${a.dollars.endRate.source}).`
        : `In dollars: not shown (${a.dollars.unavailable}).`,
      "",
    ]),
    ...(p.groups && p.groups.rows.length
      ? [
          `### ${label} by ${p.groups.by}`,
          "",
          "| Group | Positions | Realized | Voids | Unrealized (exit) | Unrealized (mid) | Pending |",
          "| --- | --- | --- | --- | --- | --- | --- |",
          ...p.groups.rows.map(
            (g) =>
              `| ${g.group} | ${String(g.positions)} | ${n(g.realized.total)} | ${n(g.voids.total)} | ${n(g.unrealized.total)}${g.stale ? " (stale)" : ""} | ${n(g.unrealizedMid.total)} | ${n(g.pending.total)} |`,
          ),
          "",
        ]
      : []),
    ...(s.rows.length
      ? [
          `### ${label} by period (the latest 14)`,
          "",
          "| Account | Period | Realized | Change in unrealized | Total | Cumulative | Ending equity | Ties out |",
          "| --- | --- | --- | --- | --- | --- | --- | --- |",
          ...s.rows
            .slice(-14)
            .map(
              (x) =>
                `| ${x.account} | ${x.period} | ${text(x.realized)} | ${text(x.unrealizedChange)} | ${text(x.total)} | ${text(x.cumulative)} | ${text(x.endEquity)} | ${x.tiesOut ? "yes" : "NO"} |`,
            ),
          "",
          ...s.returns.map(
            (x) =>
              `Returns for ${x.accountId}: simple ${n(x.simple)} (total P&L ÷ the money put in); time-weighted ${n(x.timeWeighted)} (not distorted by deposits and withdrawals).`,
          ),
          "",
        ]
      : []),
    `Execution costs fed to Task 016: ${String(f.comparisons.length)} fills compared, ${String(f.skipped.length)} skipped (no linked call, or no estimate at the decision time). Mean actual over predicted per contract: ${n(f.bias.meanExcessPerContract)}.`,
    ...(r.methods.length
      ? [
          `Results on record by lot method: ${r.methods.map((m) => `${m.accountId} ${m.lotMethod} (${String(m.results)})`).join(", ")}.`,
        ]
      : []),
    "",
  ];
}

/** @param at unix ms @param types paper and live, kept apart */
export function renderPnl(at: number, types: readonly TypeReport[]): string {
  return [
    `# Realized and unrealized P&L — ${new Date(at).toISOString()}`,
    "",
    "From the portfolio ledger, in exact decimal arithmetic. Paper and live are reported separately and never added together. Realized, unrealized and pending are separate figures. These are records, not tax advice.",
    "",
    ...types.flatMap(renderType),
  ].join("\n");
}
