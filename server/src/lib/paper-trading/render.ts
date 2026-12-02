/**
 * Task 027 — the live paper and replay reports as markdown. Every page
 * says SIMULATED and the simulation settings version first, so a paper
 * result is never read as a real one. Pure.
 */

import type { OptimismReport } from "./optimism.ts";
import type { PaperReport } from "./report-read.ts";
import type { replay } from "./replay.ts";

type Replay = Awaited<ReturnType<typeof replay>>;
const n = (x: number | null) => (x === null ? "—" : String(Math.round(x * 100_000) / 100_000));
const table = (head: string[], rows: (string | number | null)[][]) =>
  [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map((c) => (c === null ? "—" : String(c))).join(" | ")} |`),
  ].join("\n");

function optimism(o: OptimismReport): string {
  return [
    "## Optimism check",
    "",
    `Verdict: **${o.verdict}**. Advantage is the paper fill's edge over what the book and trades showed shortly after, per contract (positive: paper was better than the evidence supports).`,
    "",
    table(
      ["Group", "Fills", "With evidence", "Mean advantage / contract", "Resting fills unsupported"],
      [o.all, ...o.rows].map((r) => [
        r.group,
        r.fills,
        r.withEvidence,
        n(r.meanAdvantagePerContract),
        r.restingUnsupported,
      ]),
    ),
  ].join("\n");
}

/** @param r the live paper report @param runId the workflow run */
export function renderPaperReport(r: PaperReport, runId: string): string {
  return [
    `# ${r.label} — simulation settings v${String(r.settingsVersion)} — run ${runId} — ${new Date(r.asOf).toISOString()}`,
    "",
    "Every number here is simulated: no order reached a venue and no money moved.",
    "",
    "## Paper accounts",
    "",
    r.accounts.length
      ? table(
          ["Account", "Strategy", "Status", "Starting capital", "Cash", "Season P&L (simulated)"],
          r.accounts.map((a) => [
            a.id,
            a.strategy,
            a.archived ? `archived → ${a.replacedBy ?? ""}` : "active",
            a.startingCapital,
            a.cash,
            a.seasonPnl,
          ]),
        )
      : "No paper account: the owner opens one with `paper:admin create-account`.",
    "",
    `P&L final: ${r.pnlFinal === null ? "no accounts" : r.pnlFinal ? "yes" : "no (see Task 023's reasons)"}.`,
    "",
    "## Orders and fills",
    "",
    `Orders: ${String(r.orders.total)} (${
      Object.entries(r.orders.states)
        .map(([k, v]) => `${k} ${String(v)}`)
        .join(", ") || "none"
    }). Fills: ${String(r.fills.total)} (${
      Object.entries(r.fills.rules)
        .map(([k, v]) => `${k} ${String(v)}`)
        .join(", ") || "none"
    }); simulated fees ${n(r.fills.fees)}.`,
    "",
    `Predicted vs simulated costs (Task 016, as paper): ${String(r.costs.n)} fills, mean excess ${n(r.costs.meanExcessPerContract)} a contract.`,
    "",
    optimism(r.optimism),
    "",
    "## Paper vs live",
    "",
    `${r.paperVsLive.status}.`,
    ...(r.paperVsLive.rows.length
      ? [
          "",
          table(
            ["Group", "Pairs", "Mean gap / contract"],
            r.paperVsLive.rows.map((x) => [x.group, x.n, n(x.meanGapPerContract)]),
          ),
        ]
      : []),
    "",
  ].join("\n");
}

/** @param r the replay report @param runId the workflow run */
export function renderReplay(r: Replay, runId: string): string {
  const states: Record<string, number> = {};
  for (const s of r.states) states[s.state] = (states[s.state] ?? 0) + 1;
  const rejected = r.placed.filter((p) => p.state === "rejected").flatMap((p) => p.reasons);
  const why: Record<string, number> = {};
  for (const x of rejected) why[x] = (why[x] ?? 0) + 1;
  return [
    `# ${r.label} — simulation settings v${String(r.settingsVersion)} — run ${runId}`,
    "",
    `Period ${new Date(r.from).toISOString()} to ${new Date(r.to).toISOString()}; replay config v${String(r.config.version)}, seed ${String(r.config.seed)}; account \`${r.account}\` in a shadow ledger that was rolled back (nothing kept).`,
    "",
    `Orders requested ${String(r.requested)}, planned ${String(r.planned)}; states: ${
      Object.entries(states)
        .map(([k, v]) => `${k} ${String(v)}`)
        .join(", ") || "none"
    }. Fills: ${String(r.fills)}.`,
    "",
    "Skipped before placement (each order's spec and book are read as of its own time):",
    "",
    table(["Reason", "Orders"], Object.entries(r.skipped)),
    "",
    ...(Object.keys(why).length
      ? [
          "Rejection reasons:",
          "",
          table(
            ["Reason", "Orders"],
            Object.entries(why).sort((a, b) => b[1] - a[1]),
          ),
          "",
        ]
      : []),
    optimism(r.optimism),
    "",
    `Season P&L on the replay account (Task 023, simulated): ${r.pnl.map((p) => `${p.accountId} ${n(p.total)}`).join(", ") || "none"}; final ${r.pnlFinal ? "yes" : "no"}. Risk status (Task 026): ${String(r.risk.responses.length)} responses on, ${String(r.risk.breaches)} breaches.`,
    "",
  ].join("\n");
}
