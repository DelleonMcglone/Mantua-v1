/**
 * Task 023 — the P&L report: realized, unrealized and pending P&L from
 * the portfolio ledger, by account, period and group, with the tie-out
 * to balances, the equity curve, both return measures and the CSV
 * exports.
 *
 *   npm run pnl:report -w @mantua/server -- out=../pnl-report                       (read-only)
 *   npm run pnl:report -w @mantua/server -- out=../pnl-report record=1 period=nfl_week group=team
 *
 * A read-only run reports paper accounts only: a read of live account
 * data must be written to the audit log. With `record=1` live accounts
 * are read (and audited) and each result is stored with its lot method.
 * No order is placed and no money is moved. Writes `pnl-report.md`,
 * `.json` and the CSV files (records, not tax advice).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { audit } from "../lib/ledger/access.ts";
import type { AccountType } from "../lib/ledger/types.ts";
import { periodsCsv, realizedLotsCsv } from "../lib/pnl/csv.ts";
import { fillComparisons } from "../lib/pnl/fills-feed.ts";
import { getPnl } from "../lib/pnl/get-pnl.ts";
import { GROUP_KEYS, type GroupKey } from "../lib/pnl/group.ts";
import type { PeriodKind } from "../lib/pnl/periods.ts";
import { renderPnl, type TypeReport } from "../lib/pnl/render.ts";
import { pnlSeries } from "../lib/pnl/series-read.ts";
import { recordedMethods, recordPnl } from "../lib/pnl/store.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const KINDS: readonly string[] = ["day", "nfl_week", "season", "all"];

async function main(): Promise<void> {
  const out = arg("out", "../pnl-report");
  const record = arg("record", "0") === "1";
  const period = (
    KINDS.includes(arg("period", "all")) ? arg("period", "all") : "all"
  ) as PeriodKind;
  const by = arg("group", "game");
  const group: GroupKey = GROUP_KEYS.find((k) => k === by) ?? "game";
  const now = Date.now();
  mkdirSync(out, { recursive: true });
  const types: TypeReport[] = [];
  let note: string | null = null;
  try {
    for (const type of record
      ? (["paper", "live"] as AccountType[])
      : (["paper"] as AccountType[])) {
      await audit(db, "pnl-report", type, "read the ledger for P&L", { asOf: now });
      const result = await getPnl(db, type, period, group, now, "exit", now);
      const series = await pnlSeries(db, type, "day", now, now);
      if (record)
        for (const p of result.states.periods) await recordPnl(db, now, result.period, p, "exit");
      types.push({
        result,
        series,
        feed: await fillComparisons(db, type, now, now),
        methods: await recordedMethods(db),
      });
      writeFileSync(
        join(out, `realized-lots-${type}.csv`),
        `${realizedLotsCsv(result.states.ends)}\n`,
      );
      writeFileSync(join(out, `pnl-by-day-${type}.csv`), `${periodsCsv(series.rows)}\n`);
    }
  } catch (e) {
    if (!/does not exist/.test(errorText(e))) throw e;
    note = "This database has no portfolio ledger tables yet (migrations 0048 and 0049).";
  }
  const live = record
    ? ""
    : "\n## LIVE accounts\n\nNot read. A read of live account data must be written to the audit log, and this run is read-only.\n";
  writeFileSync(
    join(out, "pnl-report.md"),
    note ? `# Realized and unrealized P&L\n\n${note}\n` : `${renderPnl(now, types)}${live}`,
  );
  const plain = types.map((t) => ({
    accountType: t.result.accountType,
    period: t.result.period,
    lotMethod: t.result.lotMethod,
    markMethod: t.result.markMethod,
    final: t.result.final,
    notFinalBecause: t.result.notFinalBecause,
    accounts: t.result.accounts,
    groups: t.result.groups,
    curve: t.series.curve,
    returns: t.series.returns,
    executionCosts: {
      compared: t.feed.comparisons.length,
      skipped: t.feed.skipped,
      bias: t.feed.bias,
    },
  }));
  writeFileSync(
    join(out, "pnl-report.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), note, recorded: record, types: plain }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      note,
      recorded: record,
      types: plain.map((t) => ({
        type: t.accountType,
        accounts: t.accounts.length,
        final: t.final,
        lotMethod: t.lotMethod,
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
