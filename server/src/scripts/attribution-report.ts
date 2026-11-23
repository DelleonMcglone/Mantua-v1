/**
 * Task 025 — the performance attribution report: weekly during the
 * season (the NFL week ending now) and per season.
 *
 *   npm run attribution:report -w @mantua/server -- out=../attribution-report              (paper, read-only)
 *   npm run attribution:report -w @mantua/server -- out=../attribution-report period=season live=1
 *
 * With `live=1` live accounts are read too, and each read is written to
 * the audit log. The report proposes findings for the owner's approval
 * and changes nothing. Writes `attribution-report.md` and `.json`, with
 * every trade's report card in the JSON.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { attributeAt } from "../lib/attribution/attribute-read.ts";
import { renderAttribution } from "../lib/attribution/render.ts";
import { errorText } from "../lib/error-text.ts";
import { audit } from "../lib/ledger/access.ts";
import type { AccountType } from "../lib/ledger/types.ts";
import type { PeriodKind } from "../lib/pnl/periods.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const out = arg("out", "../attribution-report");
  const live = arg("live", "0") === "1";
  const period: PeriodKind = arg("period", "nfl_week") === "season" ? "season" : "nfl_week";
  const now = Date.now();
  mkdirSync(out, { recursive: true });
  const results = [];
  let note: string | null = null;
  try {
    for (const type of live ? (["paper", "live"] as AccountType[]) : (["paper"] as AccountType[])) {
      await audit(db, "attribution-report", type, "read the ledger for attribution", { asOf: now });
      results.push(await attributeAt(db, period, type, null, now, now));
    }
  } catch (e) {
    if (!/does not exist/.test(errorText(e))) throw e;
    note = "This database has no portfolio ledger tables yet (migrations 0048 to 0050).";
  }
  const liveNote = live
    ? ""
    : "\n## LIVE accounts\n\nNot read. A read of live account data must be written to the audit log, and this run is read-only.\n";
  writeFileSync(
    join(out, "attribution-report.md"),
    note
      ? `# Performance attribution\n\n${note}\n`
      : `${renderAttribution(now, results)}${liveNote}`,
  );
  writeFileSync(
    join(out, "attribution-report.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), note, period, results }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      note,
      period,
      results: results.map((r) => ({
        type: r.accountType,
        produced: r.produced,
        trades: r.produced ? r.trades : 0,
      })),
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
