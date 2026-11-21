/**
 * Task 014 — run the EV bias backtest and write its report.
 *
 *   npm run ev:backtest -w @mantua/server -- out=../ev-backtest
 *
 * Reads only: settled contracts, stored books and consensus at the decision
 * times. Writes `ev-backtest.json` and `ev-backtest.md` (before costs) to
 * `out`, with the saved configuration. In production it runs read-only
 * through `.github/workflows/ev-backtest.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { backtestEntries } from "../lib/ev/backtest-read.ts";
import { BACKTEST_CONFIG, biasReport } from "../lib/ev/bias.ts";
import { renderBias } from "../lib/ev/bias-render.ts";

async function main(): Promise<void> {
  const out = process.argv.find((a) => a.startsWith("out="))?.slice(4) ?? "../ev-backtest";
  const entries = await backtestEntries(db, BACKTEST_CONFIG);
  const report = biasReport(entries, BACKTEST_CONFIG);
  const at = new Date().toISOString();
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "ev-backtest.json"),
    `${JSON.stringify({ generatedAt: at, entries, report }, null, 2)}\n`,
  );
  writeFileSync(join(out, "ev-backtest.md"), renderBias(report, at));
  console.log(
    JSON.stringify({ entries: entries.length, overall: report.overall, note: report.note }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
