/**
 * Task 018 — the sizing report: the sizing backtest (a SIMULATION on
 * settled contracts with stored books, never the vault), the default it
 * supports, and the week's slate sized on paper capital.
 *
 *   npm run sizing:report -w @mantua/server -- out=../sizing-report
 *
 * Reads only; no order is placed or prepared. Writes `sizing-report.md`
 * and `sizing-report.json`. In production it runs read-only through
 * `.github/workflows/sizing-report.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { exposureToolsAt, slateGameIds } from "../lib/exposure/fit-read.ts";
import { db } from "../db/client.ts";
import { contractSettlements } from "../db/schema/contract-spec.ts";
import { canonicalGames } from "../db/schema/odds-games.ts";
import { costModelFromDb } from "../lib/costs/store.ts";
import { errorText } from "../lib/error-text.ts";
import { readEvInputs } from "../lib/ev/ev-inputs-read.ts";
import {
  chooseDefault,
  LOSS_THRESHOLD,
  sizingBacktest,
  type BacktestItem,
} from "../lib/sizing/backtest.ts";
import { paperPortfolio } from "../lib/sizing/portfolio.ts";
import { readSettings, settingsAt } from "../lib/sizing/settings.ts";
import { opportunityOf, sizeSlateAt } from "../lib/sizing/size-read.ts";

/** Decision times before kickoff, as in Task 014's backtest. */
const DECISIONS_MS = [24 * 3_600_000, 3_600_000];
const VAULT_LAST_SEASON = 2009;
const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const n = (x: number | null | undefined): string =>
  x === null || x === undefined ? "—" : String(x);
/** A database without the venue or settlement tables (a local copy) reports that instead of failing. */
const orNull = async <T>(f: () => Promise<T>): Promise<T | null> =>
  f().catch((e: unknown) => {
    if (/does not exist/.test(errorText(e))) return null;
    throw e;
  });

async function items(): Promise<BacktestItem[]> {
  const costs = await costModelFromDb(db);
  const rows = await db
    .select({
      contractId: contractSettlements.contractId,
      payout: contractSettlements.actualPayout,
      kickoff: canonicalGames.kickoffAt,
      season: canonicalGames.season,
    })
    .from(contractSettlements)
    .innerJoin(canonicalGames, eq(canonicalGames.gameId, contractSettlements.canonicalGameId));
  const out: BacktestItem[] = [];
  for (const r of rows) {
    if (r.season <= VAULT_LAST_SEASON) continue; // the vault is never used
    for (const before of DECISIONS_MS) {
      const i = await readEvInputs(db, r.contractId, "yes", 1, r.kickoff.getTime() - before, costs);
      // Polymarket winner markets pay a tie 50-50, so a settled payout is 0, 0.5 or 1 and never a void
      if (i)
        out.push({
          opp: opportunityOf(i),
          season: r.season,
          payout: Number(r.payout),
          voided: false,
        });
    }
  }
  return out;
}

async function main(): Promise<void> {
  const out = arg("out", "../sizing-report");
  const now = Date.now();
  const { versions, paperCapitalUsd } = readSettings();
  const v = settingsAt(versions, now);
  if (!v) throw new Error("no risk settings in force");
  const settled = (await orNull(items)) ?? [];
  const rows = sizingBacktest(settled, v, paperCapitalUsd);
  const choice = chooseDefault(rows);
  // Task 024: slate sizing uses the pre-trade exposure check
  const tools = await orNull(async () => exposureToolsAt(db, await slateGameIds(db, now), now));
  const slate = await orNull(() =>
    sizeSlateAt(db, now, paperPortfolio(paperCapitalUsd), versions, tools?.fitFor),
  );
  const md = [
    `# Sizing report — ${new Date(now).toISOString()}`,
    "",
    `**Every figure in the backtest is a simulation.** Paper capital ${String(paperCapitalUsd)} dollars; settings version ${String(v.version)} (mode ${v.settings.mode}); ${String(settled.length)} settled opportunities with stored books; the vault is never read.`,
    "",
    "## Backtest of sizing rules (simulation)",
    "",
    `| Rule | Bets | Total return | 95% interval | Growth per slate | Max drawdown | Longest losing streak | Volatility | P(ending ${String(LOSS_THRESHOLD * 100)}% down) | Caps binding |`,
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${r.rule} | ${String(r.bets)} | ${n(r.totalReturn)} | ${r.totalReturnCi ? `${String(r.totalReturnCi[0])} to ${String(r.totalReturnCi[1])}` : "—"} | ${n(r.growthRate)} | ${n(r.maxDrawdown)} | ${String(r.longestLosingStreak)} | ${n(r.volatility)} | ${n(r.probabilityBelowLossThreshold)} | ${n(r.capsBindingShare)} |`,
    ),
    "",
    `**Default supported by the backtest:** ${choice.mode === "no_trades" ? "no trades" : `Kelly × ${n(choice.kellyFraction)}`}. ${choice.why}`,
    "",
    "## The week's slate, sized on paper capital",
    "",
    slate
      ? `${String(slate.sized.length)} sized, ${String(slate.leftOut.length)} left out. Total ${String(slate.totals.dollars)} dollars (${String(slate.totals.pctOfCapital)} of capital); slate limit: ${slate.totals.limit}.`
      : "This database has no venue tables: the slate is not sized here.",
    "",
    ...(slate?.sized.length
      ? [
          "| Contract | Contracts | Dollars | Decided by |",
          "| --- | --- | --- | --- |",
          ...slate.sized.map(
            (s) =>
              `| ${s.contractId.slice(0, 14)}… | ${String(s.contracts)} | ${String(s.dollars)} | ${s.bindingLimit} |`,
          ),
          "",
        ]
      : []),
    ...(slate?.leftOut.length
      ? [
          "| Left out: reason | Contracts |",
          "| --- | --- |",
          ...[...new Set(slate.leftOut.map((x) => x.reason))].map(
            (reason) =>
              `| ${reason} | ${String(slate.leftOut.filter((x) => x.reason === reason).length)} |`,
          ),
          "",
        ]
      : []),
    ...(slate ? slate.flags : []),
    "",
    "A recommendation only: you decide. No order is placed or prepared.",
    "",
  ];
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "sizing-report.md"), md.join("\n"));
  writeFileSync(
    join(out, "sizing-report.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), simulation: true, settingsVersion: v.version, settled: settled.length, backtest: rows, default: choice, slate }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      settled: settled.length,
      default: choice.mode,
      sized: slate?.sized.length ?? null,
      leftOut: slate?.leftOut.length ?? null,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
