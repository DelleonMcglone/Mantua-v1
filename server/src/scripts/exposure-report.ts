/**
 * Task 024 — the daily exposure report: capital allocation against the
 * limits, exposure by outcome, team, factor, signal, venue and
 * settlement source, concentration, and portfolio risk with and without
 * correlation.
 *
 *   npm run exposure:report -w @mantua/server -- out=../exposure-report            (read-only)
 *   npm run exposure:report -w @mantua/server -- out=../exposure-report record=1   (stores snapshots)
 *
 * A read-only run reports paper accounts only: a read of live account
 * data must be written to the audit log. With `record=1` live accounts
 * are read (and audited), the daily snapshot is stored, and so is the
 * pre-kickoff snapshot of an NFL week on the first run inside the 24
 * hours before its first kickoff. Alerts come from the latest snapshot.
 * No order is placed and nothing is rebalanced.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { getExposure, getPortfolioRisk } from "../lib/exposure/get-exposure.ts";
import { renderExposure, type TypeReport } from "../lib/exposure/render.ts";
import { preKickoffWeek, storeSnapshot } from "../lib/exposure/snapshots.ts";
import { audit } from "../lib/ledger/access.ts";
import type { AccountType } from "../lib/ledger/types.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const out = arg("out", "../exposure-report");
  const record = arg("record", "0") === "1";
  const now = Date.now();
  mkdirSync(out, { recursive: true });
  const types: TypeReport[] = [];
  let note: string | null = null;
  try {
    for (const type of record
      ? (["paper", "live"] as AccountType[])
      : (["paper"] as AccountType[])) {
      await audit(db, "exposure-report", type, "read the ledger for exposure", { asOf: now });
      const exposure = await getExposure(db, type, now);
      const risk = await getPortfolioRisk(db, type, now, true);
      let snapshot: string | null = null;
      if (record) {
        await storeSnapshot(db, exposure, "daily", null);
        const week = await preKickoffWeek(db, type, now);
        if (week) await storeSnapshot(db, exposure, "pre_kickoff", week);
        snapshot = week ? `daily, and pre-kickoff for ${week}` : "daily";
      }
      types.push({ exposure, risk, snapshot });
    }
  } catch (e) {
    if (!/does not exist/.test(errorText(e))) throw e;
    note = "This database has no portfolio ledger tables yet (migrations 0048 to 0050).";
  }
  const live = record
    ? ""
    : "\n## LIVE accounts\n\nNot read. A read of live account data must be written to the audit log, and this run is read-only.\n";
  writeFileSync(
    join(out, "exposure-report.md"),
    note
      ? `# Capital allocation and exposure\n\n${note}\n`
      : `${renderExposure(now, types)}${live}`,
  );
  writeFileSync(
    join(out, "exposure-report.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), note, recorded: record, types }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      note,
      recorded: record,
      types: types.map((t) => ({
        type: t.exposure.accountType,
        accounts: t.exposure.accounts,
        positions: t.risk.positions,
        alerts: t.exposure.alerts.length,
        correlationModel: t.exposure.correlationModel,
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
