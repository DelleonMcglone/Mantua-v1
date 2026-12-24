/**
 * Task 022 — the daily portfolio and reconciliation report: for paper
 * and for live accounts, separately, the balances and positions derived
 * from the ledger, each open position's mid and exit value, and the
 * reconciliation of each live account against its venue.
 *
 *   npm run portfolio:report -w @mantua/server -- out=../portfolio-report             (read-only)
 *   npm run portfolio:report -w @mantua/server -- out=../portfolio-report reconcile=1 (stores runs)
 *
 * A read-only run reports paper accounts only: a read of live account
 * data must be written to the audit log, which a read-only run cannot do.
 * With `reconcile=1` live accounts are read (and audited) and each is
 * reconciled through its venue's approved reader, the run stored. No
 * reader is approved yet, so a live account's run says so and compares
 * nothing. No order is placed and no money is moved. Writes
 * `portfolio-report.md` and `.json`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { audit } from "../lib/ledger/access.ts";
import { marksAt } from "../lib/ledger/mark-read.ts";
import { markKey } from "../lib/ledger/mark.ts";
import { held } from "../lib/ledger/positions.ts";
import { getBalances, getPositions } from "../lib/ledger/read.ts";
import { reconcileAccount, type RunResult } from "../lib/ledger/reconcile-run.ts";
import { renderPortfolio, type TypeReport } from "../lib/ledger/render.ts";
import { accountsOf } from "../lib/ledger/store.ts";
import type { AccountType } from "../lib/ledger/types.ts";
import { readerFor } from "../lib/ledger/venue-report.ts";

const LIVE_NOT_READ =
  "\n## LIVE accounts\n\nNot read. A read of live account data must be written to the audit log, and this run is read-only.\n";
const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function reportFor(type: AccountType, now: number, record: boolean): Promise<TypeReport> {
  await audit(db, "portfolio-report", type, "read balances and positions", { asOf: now });
  const balances = await getBalances(db, type, now);
  const positions = await getPositions(db, type, now);
  const reconciliation: RunResult[] = [];
  if (record)
    for (const a of await accountsOf(db, type))
      reconciliation.push(
        await reconcileAccount(db, a, readerFor(a.venue), now, "portfolio-report"),
      );
  return {
    accountType: type,
    balances,
    positions,
    marks: await marksAt(db, held(positions.positions), now),
    reconciliation,
  };
}

async function main(): Promise<void> {
  const out = arg("out", "../portfolio-report");
  const record = arg("reconcile", "0") === "1";
  const now = Date.now();
  const types: TypeReport[] = [];
  let note: string | null = null;
  try {
    // live account data is read only when the read can be written to the audit log
    for (const t of record ? (["paper", "live"] as const) : (["paper"] as const))
      types.push(await reportFor(t, now, record));
  } catch (e) {
    if (!/does not exist/.test(errorText(e))) throw e;
    note = "This database has no portfolio ledger tables yet (migration 0048).";
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "portfolio-report.md"),
    note
      ? `# Portfolio and reconciliation\n\n${note}\n`
      : `${renderPortfolio(now, types)}${record ? "" : LIVE_NOT_READ}`,
  );
  writeFileSync(
    join(out, "portfolio-report.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date(now).toISOString(),
        note,
        types: types.map((t) => ({
          accountType: t.accountType,
          balances: t.balances,
          positions: { ...t.positions, info: undefined },
          marks: held(t.positions.positions).flatMap((p) => {
            const mark = t.marks.get(markKey(p.accountId, p.contractId));
            return mark ? [{ accountId: p.accountId, ...mark }] : [];
          }),
          reconciliation: t.reconciliation,
        })),
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      note,
      reconciled: record,
      accounts: Object.fromEntries(types.map((t) => [t.accountType, t.balances.accounts.length])),
      issues: types.flatMap((t) => t.reconciliation).reduce((a, r) => a + r.issues.length, 0),
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
