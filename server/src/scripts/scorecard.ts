/**
 * Task 090 (roadmap P0.4) — render the production performance scorecard.
 *
 *   npm run scorecard -w @mantua/server -- source=<url|file> [out=<path>] [from=YYYY-MM-DD] [to=YYYY-MM-DD]
 *
 * `source` is a `/api/calibration` URL (public, no auth) or a saved JSON
 * file. The raw JSON is written beside the Markdown so the document can be
 * re-rendered byte-for-byte; the Markdown prints the input's SHA-256.
 * Reads nothing but the report; writes nothing but the two files.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { renderScorecard, type ScorecardInput } from "../lib/forecast/scorecard.ts";

const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function load(source: string, from: string, to: string): Promise<ScorecardInput> {
  if (/^https?:\/\//.test(source)) {
    const url = new URL(source);
    if (from) url.searchParams.set("from", from);
    if (to) url.searchParams.set("to", to);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url.toString()} answered ${String(res.status)}`);
    return (await res.json()) as ScorecardInput;
  }
  return JSON.parse(readFileSync(source, "utf8")) as ScorecardInput;
}

async function main(): Promise<void> {
  const source = arg("source", "http://localhost:3001/api/calibration");
  const from = arg("from", "");
  const to = arg("to", "");
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const out = arg("out", `docs/scorecards/${day}-calibration-scorecard.md`);
  const report = await load(source, from, to);
  const md = renderScorecard(report, { source, renderedAt: now });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, md);
  const jsonPath = out.replace(/\.md$/, "") + ".json";
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n");
  console.log(`scorecard: ${out}\ninput: ${jsonPath}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
