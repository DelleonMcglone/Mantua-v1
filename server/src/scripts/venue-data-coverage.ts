/**
 * Task 012 (D-164) — print the daily venue-data coverage report, and the
 * owner's review queue grouped by wording template.
 *
 *   npm run venue-data:coverage -w @mantua/server -- date=2026-11-22
 *   npm run venue-data:coverage -w @mantua/server -- queue
 *
 * Read-only. Operator output: it shows coverage, spread, depth and feed
 * statistics, and settlement wording; no venue price series.
 */

import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { buildCoverage } from "../lib/venue-data/coverage-read.ts";
import { renderCoverage } from "../lib/venue-data/coverage-render.ts";
import { parseDay } from "../lib/venue-data/ops-params.ts";
import { reviewQueueByTemplate } from "../lib/venue-data/review-read.ts";

async function main(): Promise<void> {
  if (process.argv.includes("queue")) {
    for (const t of await reviewQueueByTemplate(db, "polymarket")) {
      console.log(
        `## Template ${t.templateId} (${t.marketKind}) — ${String(t.contracts)} contracts, ${String(t.games.length)} games`,
      );
      console.log(`Reasons: ${t.reasons.join(", ")}\n`);
      console.log("Raw wording (one contract, verbatim):\n");
      console.log(`${t.example}\n`);
    }
    return;
  }
  const raw = process.argv.find((a) => a.startsWith("date="))?.slice("date=".length);
  const day = parseDay(raw, Date.now());
  if (!day.ok) throw new Error(day.error);
  console.log(renderCoverage(await buildCoverage(db, "polymarket", day.value)));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
