/**
 * Price-gap test — run the pre-registered test and write its result.
 *
 *   npm run edge:price-gap -w @mantua/server -- out=../price-gap [reading=first|final]
 *
 * Plan: `docs/benchmarks/price-gap-2026-11-29/pre-registration.md`; its
 * SHA-256 is printed in every result. Reads only: settled Polymarket
 * winner contracts, stored books, the consensus and settlements. Writes
 * `price-gap.json` and `price-gap.md` (counts and aggregates) and
 * `price-gap-detail.json` (every side with its prices: operator-only,
 * D-139 condition 2, never committed). Without `reading=` every run is
 * interim. In production it runs read-only through
 * `.github/workflows/price-gap.yml`.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { costModelFromDb } from "../lib/costs/store.ts";
import { errorText } from "../lib/error-text.ts";
import { PLAN_PATH, PRIMARY_THRESHOLD } from "../lib/price-gap/plan.ts";
import { tradesAt, type Reading } from "../lib/price-gap/measures.ts";
import { readPriceGap } from "../lib/price-gap/read.ts";
import { renderPriceGap } from "../lib/price-gap/render.ts";
import { priceGapReport } from "../lib/price-gap/report.ts";

const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const out = arg("out", "../price-gap");
  const asked = arg("reading", "");
  if (asked !== "" && asked !== "first" && asked !== "final")
    throw new Error("reading must be first or final");
  const reading: Reading | null = asked === "" ? null : asked;
  // the plan is read from the repository root, where the workspace script runs one level down
  const plan = readFileSync(join(import.meta.dirname, "../../..", PLAN_PATH));
  const sha256 = createHash("sha256").update(plan).digest("hex");
  const input = await readPriceGap(db, await costModelFromDb(db), Date.now());
  const report = priceGapReport(input, sha256, new Date().toISOString(), reading);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "price-gap.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(out, "price-gap.md"), renderPriceGap(report));
  writeFileSync(
    join(out, "price-gap-detail.json"),
    `${JSON.stringify(
      {
        planSha256: sha256,
        games: input.byDecision,
        primaryTrades: input.byDecision.map((g) => tradesAt(g, PRIMARY_THRESHOLD)),
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    JSON.stringify({
      plan: sha256,
      kickedOff: report.kickedOff,
      coverage: report.coverage.map((c) => ({
        decision: c.decision,
        settled: c.settled,
        freshBook: c.freshBook,
        eligible: c.eligible,
      })),
      trades: report.results.map((r) => r.primary.trades),
      verdict: report.verdict.status,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
