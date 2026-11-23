/**
 * Task 029 — the Stage 2 gate's production integrity audit, read-only.
 *
 *   npm run gate2:prod-audit -w @mantua/server -- [out=<dir>]
 *
 * Refuses to start unless the database session is read-only (the workflow
 * sets default_transaction_read_only). Writes stage2-prod-audit.json:
 * record triggers (check 11), the preview requirement over every paper
 * order (check 8), the P&L tie-out for every paper account and period and
 * the live accounts' reconciliation (check 6), the seeded signal sample
 * (check 1), the paper optimism check (check 7), findings by status
 * (check 9) and the legacy inventory (amendment A-1).
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { ELIGIBILITY_URL } from "../lib/ev/signal.ts";
import { errorText } from "../lib/error-text.ts";
import { counts, previewRows, recordTriggers } from "../lib/gate2/prod-reads.ts";
import { previewViolations } from "../lib/gate2/preview-check.ts";
import { sampleOf, signalViolations } from "../lib/gate2/signals-check.ts";
import { paperReport } from "../lib/paper-trading/report-read.ts";
import { getPnl } from "../lib/pnl/get-pnl.ts";
import { assessSlate } from "../lib/trade-quality/assess-read.ts";
import { arg } from "./odds-shared.ts";

const SEED = 20261123;
const PERIODS = ["day", "nfl_week", "season", "all"] as const;

async function tieOuts(now: number) {
  const out = [];
  for (const period of PERIODS) {
    const p = await getPnl(db, "paper", period, null, now, "exit", now);
    for (const x of p.states.periods)
      out.push({
        period,
        accountId: x.accountId,
        ok: x.tieOut.ok,
        difference: String(x.tieOut.difference),
      });
  }
  return out;
}

async function signals(now: number) {
  const list = JSON.parse(readFileSync(ELIGIBILITY_URL, "utf8")) as {
    signals: { signal: string; status: string }[];
  };
  const approved = list.signals.filter((s) => s.status === "approved").map((s) => s.signal);
  const slate = await assessSlate(db, now);
  const sample = sampleOf(slate.all, 20, SEED).map(({ assessment: a, facts: f }) => ({
    contractId: f.contractId,
    call: a.call,
    signal: { approved: f.signal.approved, source: f.signal.source },
    evLabel: f.ev.label,
    sizeContracts: f.size.contracts,
  }));
  return {
    seed: SEED,
    slateSize: slate.all.length,
    approved,
    sample,
    violations: signalViolations(sample, approved),
  };
}

async function main(): Promise<void> {
  const ro = (await db.execute(sql.raw("show transaction_read_only"))).rows;
  if ((ro[0] as { transaction_read_only?: string } | undefined)?.transaction_read_only !== "on")
    throw new Error(
      "refusing: the session is not read-only (set default_transaction_read_only=on)",
    );
  const now = Date.now();
  const rows = await previewRows(db);
  const section = async <T>(f: () => Promise<T>) =>
    f().catch((e: unknown) => ({ error: errorText(e) }));
  const report = {
    asOf: new Date(now).toISOString(),
    triggers: await section(() => recordTriggers(db)),
    preview: {
      orders: rows.orders.length,
      previews: rows.previews.length,
      violations: previewViolations(rows.orders, rows.previews, rows.decisions),
    },
    tieOuts: await section(() => tieOuts(now)),
    signals: await section(() => signals(now)),
    paperRealism: await section(async () => {
      const r = await paperReport(db, now, false);
      return {
        settingsVersion: r.settingsVersion,
        optimism: r.optimism,
        accounts: r.accounts.length,
      };
    }),
    counts: await section(() => counts(db)),
  };
  const out = resolve(arg("out", "../stage2-prod-audit"));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "stage2-prod-audit.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`wrote ${join(out, "stage2-prod-audit.json")}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
