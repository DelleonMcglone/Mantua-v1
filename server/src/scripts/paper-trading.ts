/**
 * Task 027 — live paper trading: run the paper engine up to now, then
 * write the report.
 *
 *   npm run paper:trading -w @mantua/server -- out=../paper-report             (report only, read-only)
 *   npm run paper:trading -w @mantua/server -- out=../paper-report run=1       (fill working orders; writes paper events)
 *   npm run paper:trading -w @mantua/server -- out=../paper-report run=1 live=1 (and read live fills for the gap, audited)
 *
 * `run=1` fills the owner's working paper orders against the books stored
 * since the last run and writes the fills, fees and settlements to the
 * ledger as paper events. Nothing here can reach a venue: paper orders
 * are filled only against stored data.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { audit } from "../lib/ledger/access.ts";
import { vaultFromEnv } from "../lib/ledger/vault.ts";
import { renderPaperReport } from "../lib/paper-trading/render.ts";
import { paperReport } from "../lib/paper-trading/report-read.ts";
import { runPaperEngine } from "../lib/paper-trading/tick.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const json = (x: unknown) =>
  `${JSON.stringify(x, (_, v: unknown) => (typeof v === "bigint" ? Number(v) / 1e6 : v), 2)}\n`;

async function main(): Promise<void> {
  const out = arg("out", "../paper-report");
  const now = Date.now();
  const runId = process.env["GITHUB_RUN_ID"] ?? "local";
  mkdirSync(out, { recursive: true });
  try {
    const engine =
      arg("run", "0") === "1" ? await runPaperEngine(db, vaultFromEnv(), "live_paper", now) : null;
    const live = arg("live", "0") === "1";
    if (live)
      await audit(db, "paper-trading", "live", "read live fills for the paper-vs-live gap", {
        asOf: now,
      });
    const r = await paperReport(db, now, live);
    writeFileSync(join(out, "paper-report.md"), renderPaperReport(r, runId));
    writeFileSync(join(out, "paper-report.json"), json({ engine, report: r }));
    console.log(
      json({
        engine,
        accounts: r.accounts.length,
        orders: r.orders,
        fills: r.fills.total,
        optimism: r.optimism.verdict,
        paperVsLive: r.paperVsLive.status,
      }),
    );
  } catch (e) {
    if (!/does not exist/.test(errorText(e))) throw e;
    const why = `Paper trading tables are not in this database yet (migration 0052): ${errorText(e)}`;
    writeFileSync(join(out, "paper-report.md"), `# SIMULATED — live paper\n\n${why}\n`);
    console.log(why);
  }
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
