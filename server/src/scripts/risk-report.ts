/**
 * Task 026 — the portfolio report: daily, weekly (NFL week) or season.
 *
 *   npm run risk:report -w @mantua/server -- out=../risk-report kind=daily              (paper, read-only)
 *   npm run risk:report -w @mantua/server -- out=../risk-report kind=weekly record=1    (paper and live, recorded)
 *
 * With `record=1` live accounts are read (each read audited) and each
 * account type's `risk_status` is stored, so a new drawdown level or a
 * response turning on or off is alerted. Writes the report as markdown
 * and JSON, the CSV tables and the underwater chart. Nothing is ordered,
 * cancelled or closed.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { audit } from "../lib/ledger/access.ts";
import type { AccountType } from "../lib/ledger/types.ts";
import {
  drawdownsCsv,
  forwardCsv,
  limitsCsv,
  underwaterCsv,
  underwaterSvg,
} from "../lib/risk/report-files.ts";
import { portfolioReport, type ReportKind } from "../lib/risk/report-read.ts";
import { renderReport } from "../lib/risk/render.ts";
import { storeRiskStatus } from "../lib/risk/snapshots.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const KINDS: readonly string[] = ["daily", "weekly", "season"];

async function main(): Promise<void> {
  const out = arg("out", "../risk-report");
  const record = arg("record", "0") === "1";
  const kind = (
    KINDS.includes(arg("kind", "daily")) ? arg("kind", "daily") : "daily"
  ) as ReportKind;
  const now = Date.now();
  const runId = process.env["GITHUB_RUN_ID"] ?? "local";
  mkdirSync(out, { recursive: true });
  const md: string[] = [];
  const summary = [];
  try {
    for (const type of record
      ? (["paper", "live"] as AccountType[])
      : (["paper"] as AccountType[])) {
      await audit(db, "risk-report", type, `read the ledger for the ${kind} report`, { asOf: now });
      const r = await portfolioReport(db, type, kind, now, now);
      if (record) await storeRiskStatus(db, type, now, r.risk);
      const head = `# Mantua ${kind} report — ${type} — run ${runId} — ${new Date(now).toISOString()} — records`;
      md.push(renderReport(r, runId));
      writeFileSync(join(out, `${type}-limits.csv`), limitsCsv(head, r.risk));
      writeFileSync(join(out, `${type}-drawdowns.csv`), drawdownsCsv(head, r.risk.drawdownHistory));
      writeFileSync(
        join(out, `${type}-underwater.csv`),
        underwaterCsv(head, r.risk.drawdownHistory),
      );
      writeFileSync(
        join(out, `${type}-underwater.svg`),
        underwaterSvg(r.risk.drawdownHistory, `${type} drawdown over time`),
      );
      if (r.weekly)
        writeFileSync(join(out, `${type}-forward.csv`), forwardCsv(head, r.weekly.forward.table));
      writeFileSync(
        join(out, `${type}-report.json`),
        `${JSON.stringify(r, (_, v: unknown) => (typeof v === "bigint" ? Number(v) / 1e6 : v), 2)}\n`,
      );
      summary.push({
        type,
        final: r.final,
        incomplete: r.incomplete,
        responses: r.risk.responses.length,
        breaches: r.risk.breaches.length,
      });
    }
  } catch (e) {
    if (!/does not exist/.test(errorText(e))) throw e;
    md.push(
      `# Portfolio report (${kind})\n\nThis database has no portfolio ledger tables yet (migrations 0048 to 0051).\n`,
    );
  }
  if (!record)
    md.push(
      "## LIVE accounts\n\nNot read. A read of live account data must be written to the audit log, and this run is read-only.\n",
    );
  writeFileSync(join(out, "risk-report.md"), md.join("\n\n"));
  console.log(JSON.stringify({ kind, recorded: record, summary }));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
