/**
 * Task 016 — the costs report: each approved venue's fee schedule in
 * force, its hurdle table and chart, and the cost-accuracy check on the
 * stored books of the last days.
 *
 *   npm run costs:report -w @mantua/server -- out=../costs-report [days=7]
 *
 * Reads only. Writes `costs-report.md`, `costs-report.json` and one
 * `hurdle-<venue>.svg` per venue. In production it runs read-only through
 * `.github/workflows/costs-report.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { accuracyReport, accuracyRows } from "../lib/costs/accuracy.ts";
import { storedBooks } from "../lib/costs/accuracy-read.ts";
import { hurdleSvg, hurdleTable, renderHurdle } from "../lib/costs/hurdle.ts";
import { fileVersions, scheduleAt } from "../lib/costs/schedule.ts";
import { feeVersionsAwaitingReview, versionsOf } from "../lib/costs/store.ts";
import { errorText } from "../lib/error-text.ts";
import { FILL_HORIZON_MS, MIN_PRICE_PAIRS } from "../lib/uncertainty/constants.ts";
import { priceRiskAt } from "../lib/uncertainty/read.ts";

/** Approved venues (D-164) and the fee type their NFL markets publish. */
const VENUES = [{ venue: "polymarket", feeType: "sports_fees_v3" }] as const;
const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
/** A database without the venue or fee tables (a local copy) reports that instead of failing. */
const orNull = async <T>(f: () => Promise<T>): Promise<T | null> =>
  f().catch((e: unknown) => {
    if (/does not exist/.test(errorText(e))) return null;
    throw e;
  });

async function main(): Promise<void> {
  const out = arg("out", "../costs-report");
  const now = Date.now();
  const from = now - Number(arg("days", "7")) * 86_400_000;
  mkdirSync(out, { recursive: true });
  const md = [`# Costs report — ${new Date(now).toISOString()}`, ""];
  const json: Record<string, unknown> = { generatedAt: new Date(now).toISOString() };
  for (const { venue, feeType } of VENUES) {
    const versions = (await orNull(() => versionsOf(db, venue))) ?? fileVersions(venue);
    const v = scheduleAt(versions, now);
    const risk = await orNull(() => priceRiskAt(db, venue, now));
    const measured =
      risk && risk.medium.pairs >= MIN_PRICE_PAIRS ? Math.max(risk.medium.mean, 0) : 0;
    const table = hurdleTable(versions, feeType, now, measured);
    const books = (await orNull(() => storedBooks(db, venue, from, now))) ?? [];
    const acc = accuracyReport(
      accuracyRows(venue, books, FILL_HORIZON_MS, (b) =>
        risk && risk[b].pairs >= MIN_PRICE_PAIRS
          ? { expected: Math.max(risk[b].mean, 0), sd: risk[b].sd }
          : null,
      ),
    );
    json[venue] = { schedule: v, hurdle: table, accuracy: acc };
    md.push(
      `## ${venue}`,
      "",
      v
        ? `Fee schedule version ${String(v.version)} (${v.review}), in force from ${new Date(v.validFrom).toISOString()}: ${v.summary}`
        : "No fee schedule in force.",
      "",
      `### Hurdle over the fill price (points of edge needed), fee type ${feeType}`,
      "",
      `Fees${measured > 0 ? ` plus the measured delay of ${String(measured)} per contract (medium books)` : "; no delay measured"}. A book's spread and impact come on top: see each EV result's hurdle note.`,
      "",
      table.ok ? renderHurdle(venue, table.rows) : table.reason,
      "",
      `![Hurdle](hurdle-${venue}.svg)`,
      "",
      "### Cost accuracy on stored books",
      "",
      acc.note
        ? `${acc.note.charAt(0).toUpperCase()}${acc.note.slice(1)}: not measured, and not evidence either way.`
        : [
            "| Liquidity | Size | n | Bias (actual − predicted) | Mean abs. error | Delay bias | Impact bias | Inside 80% delay range |",
            "| --- | --- | --- | --- | --- | --- | --- | --- |",
            ...acc.groups.map(
              (g) =>
                `| ${g.liquidity} | ${String(g.size)} | ${String(g.n)} | ${String(g.bias)} | ${String(g.meanAbsError)} | ${String(g.delayBias)} | ${String(g.impactBias)} | ${String(g.insideDelayRange)} |`,
            ),
          ].join("\n"),
      "",
    );
    if (table.ok)
      writeFileSync(
        join(out, `hurdle-${venue}.svg`),
        hurdleSvg(`${venue}: edge needed over the fill price (points) by price level`, table.rows),
      );
  }
  const awaiting = (await orNull(() => feeVersionsAwaitingReview(db))) ?? [];
  json["feeVersionsAwaitingReview"] = awaiting;
  md.push(
    "## Fee schedule changes awaiting review",
    "",
    awaiting.length
      ? awaiting.map((a) => `- ${a.venue} version ${String(a.version)}`).join("\n")
      : "None.",
    "",
  );
  writeFileSync(join(out, "costs-report.md"), md.join("\n"));
  writeFileSync(join(out, "costs-report.json"), `${JSON.stringify(json, null, 2)}\n`);
  console.log(JSON.stringify({ venues: VENUES.length, awaitingReview: awaiting.length }));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
