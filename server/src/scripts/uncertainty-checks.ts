/**
 * Task 015 — the out-of-sample checks of the uncertainty module and the
 * label-change report.
 *
 *   npm run uncertainty:checks -w @mantua/server -- train=2025 test=2026 out=../uncertainty-checks
 *
 * Reads only. The width scale factor is fitted on the training seasons
 * and checked on the test seasons; the vault (2006–2009) is refused.
 * Writes `uncertainty-checks.json` and `uncertainty-checks.md`. In
 * production it runs read-only through `.github/workflows/uncertainty-checks.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { backtestEntries } from "../lib/ev/backtest-read.ts";
import { BACKTEST_CONFIG } from "../lib/ev/bias.ts";
import {
  closingCoverage,
  evCoverage,
  fitScale,
  tailRatio,
  widthVsError,
} from "../lib/uncertainty/checks.ts";
import { checkRows, DECISIONS } from "../lib/uncertainty/checks-read.ts";
import { renderChecks, type ChecksReport } from "../lib/uncertainty/checks-render.ts";
import { labelChanges } from "../lib/uncertainty/label-change.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const seasons = (s: string) => s.split(",").map(Number);

/** A database without the venue tables (a local copy) reports that, instead of failing the checks. */
async function orMissing<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch (e) {
    if (/does not exist/.test(errorText(e))) return null;
    throw e;
  }
}

async function main(): Promise<void> {
  const train = seasons(arg("train", "2025"));
  const test = seasons(arg("test", "2026"));
  const out = arg("out", "../uncertainty-checks");
  if ([...train, ...test].some((s) => !Number.isInteger(s) || s <= 2009))
    throw new Error("seasons must be after 2009: the vault (2006–2009) is never used");
  if (train.some((s) => test.includes(s)))
    throw new Error("a season cannot be both training and test");
  const rows = await checkRows(db, [...train, ...test]);
  const scale = fitScale(rows.filter((r) => train.includes(r.season)));
  const splits = (["train", "test"] as const).flatMap((split) =>
    Object.keys(DECISIONS).map((decision) => {
      const rs = rows.filter(
        (r) => (split === "train" ? train : test).includes(r.season) && r.decision === decision,
      );
      return {
        split,
        decision,
        tailRatio: tailRatio(rs),
        coverage: closingCoverage(rs),
        coverageScaled: closingCoverage(rs, scale ?? 1),
        width: widthVsError(rs),
      };
    }),
  );
  const entries = await orMissing(() => backtestEntries(db, BACKTEST_CONFIG));
  const ev = evCoverage(
    (entries ?? []).flatMap((e) =>
      e.payout === undefined || e.low === undefined || e.high === undefined
        ? []
        : [
            {
              realized: e.realized,
              central: e.predicted,
              low: e.low,
              high: e.high,
              payout: e.payout,
            },
          ],
    ),
  );
  const asOf = Date.now();
  const labels = (await orMissing(() => labelChanges(db, asOf))) ?? {
    asOf,
    games: 0,
    contracts: 0,
    awaitingReview: 0,
    notEvaluable: [],
    evaluated: 0,
    labelsChanged: 0,
    verdictMoves: [],
    rows: [],
  };
  if (!entries) ev.note = "this database has no contract settlement or venue tables";
  const report: ChecksReport = {
    generatedAt: new Date().toISOString(),
    train,
    test,
    scale,
    splits,
    ev,
    labels,
  };
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "uncertainty-checks.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(out, "uncertainty-checks.md"), renderChecks(report));
  console.log(
    JSON.stringify({
      rows: rows.length,
      scale,
      ev: ev.n,
      slate: {
        games: labels.games,
        contracts: labels.contracts,
        awaitingReview: labels.awaitingReview,
        evaluated: labels.evaluated,
      },
      notEvaluable: labels.notEvaluable,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
