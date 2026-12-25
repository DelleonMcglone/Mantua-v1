/**
 * Task 022 — the daily portfolio and reconciliation report as markdown.
 * One section per account type, each headed with the type: paper and
 * live never share a table or a total. A stale mark is shown as stale
 * with its last good value and that value's time, never as current. Pure.
 */

import type { getBalances, getPositions } from "./read.ts";
import { markKey, type Mark, type MarkKey } from "./mark.ts";
import type { RunResult } from "./reconcile-run.ts";
import type { AccountType } from "./types.ts";

export interface TypeReport {
  accountType: AccountType;
  balances: Awaited<ReturnType<typeof getBalances>>;
  positions: Awaited<ReturnType<typeof getPositions>>;
  marks: Map<MarkKey, Mark>;
  reconciliation: RunResult[];
}
const n = (x: number | string | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
const when = (t: number): string => `${new Date(t).toISOString().slice(0, 16)}Z`;

function markCells(m: Mark | undefined): string {
  if (!m) return "— | — | not marked";
  if (m.current)
    return `${n(m.current.midValue)} | ${n(m.current.exitValue)} | ${m.basis}, as of ${when(m.current.at)}`;
  return m.lastGood
    ? `— | — | STALE (${m.staleReasons.join(", ")}); last good exit value ${n(m.lastGood.exitValue)} at ${when(m.lastGood.at)}`
    : `— | — | STALE (${m.staleReasons.join(", ")}); no earlier value`;
}

/** @param r one account type's balances, positions, marks and reconciliation */
export function renderType(r: TypeReport): string[] {
  const label = r.accountType.toUpperCase();
  const open = r.positions.positions.filter((p) => p.quantity > 0);
  return [
    `## ${label} accounts`,
    "",
    ...(r.balances.accounts.length === 0 ? [`No ${r.accountType} account exists.`, ""] : []),
    ...(r.balances.accounts.length
      ? [
          `| ${label} account | Currency | Cash | Locked in orders | Locked in positions | Pending settlement | Available | In dollars |`,
          "| --- | --- | --- | --- | --- | --- | --- | --- |",
          ...r.balances.accounts.map(
            (b) =>
              `| ${b.accountId}${b.archived ? " (archived)" : ""} | ${b.currency} | ${n(b.cash)} | ${n(b.lockedInOrders)} | ${n(b.lockedInPositions)} | ${n(b.pendingSettlement)} | ${n(b.available)} | ${b.usdRate ? `${n(b.cashUsd)} (rate ${n(b.usdRate.usd)}: ${b.usdRate.source})` : "not converted: no rate"} |`,
          ),
          "",
          `${label} total in dollars: ${r.balances.totals.cashUsd === null ? "not shown, because a currency has no dollar rate" : n(r.balances.totals.cashUsd)}${r.balances.totals.archivedAccounts > 0 ? ", without the cash of archived accounts" : ""}.`,
          "",
        ]
      : []),
    ...(open.length
      ? [
          `| ${label} position | Game | Quantity | Average cost (${n(open[0]?.lotMethod)} lots) | Cost basis | Status | Mid value | Exit value | Mark |`,
          "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
          ...open.map(
            (p) =>
              `| ${p.contractId.slice(0, 14)}… | ${p.gameId} | ${n(p.quantity)} | ${n(p.averageCost)} | ${n(p.costBasis)} | ${p.status} | ${markCells(r.marks.get(markKey(p.accountId, p.contractId)))} |`,
          ),
          "",
        ]
      : [`No open ${r.accountType} position.`, ""]),
    `### ${label} reconciliation`,
    "",
    ...(r.reconciliation.length === 0 ? ["No account to reconcile.", ""] : []),
    ...r.reconciliation.flatMap((x) => [
      `- ${x.accountId}: ${x.status}${x.note ? ` (${x.note})` : ""}`,
      ...x.issues.map(
        (i) =>
          `  - ${i.kind}${i.contractId ? ` ${i.contractId.slice(0, 14)}…` : ""}: Mantua ${n(i.derived)}, venue ${n(i.reported)}, difference ${n(i.difference)}. Likely cause: ${i.likelyCause}. Events: ${i.eventIds.join(", ") || "none"}.`,
      ),
    ]),
    "",
  ];
}

/** @param at unix ms @param types the paper and the live report, kept apart */
export function renderPortfolio(at: number, types: readonly TypeReport[]): string {
  return [
    `# Portfolio and reconciliation — ${new Date(at).toISOString()}`,
    "",
    "Read-only. Balances and positions are derived from the event ledger. Paper and live accounts are reported separately and are never added together. No order is placed, changed or cancelled, and no money is moved.",
    "",
    ...types.flatMap(renderType),
  ].join("\n");
}
