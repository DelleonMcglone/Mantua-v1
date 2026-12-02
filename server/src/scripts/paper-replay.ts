/**
 * Task 027 — historical replay and the optimism check.
 *
 *   npm run paper:replay -w @mantua/server -- out=../paper-replay
 *   npm run paper:replay -w @mantua/server -- out=../paper-replay to=2026-11-30T00:00:00Z
 *
 * Runs `docs/paper/replay-config.json`'s seeded orders against the books
 * recorded in the lookback before `to` (now by default), in a shadow
 * ledger inside one transaction that is always rolled back: nothing is
 * kept and live paper is never touched. Writes the report as markdown and
 * JSON. Nothing here can reach a venue.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { renderReplay } from "../lib/paper-trading/render.ts";
import { readReplayConfig } from "../lib/paper-trading/replay-orders.ts";
import { replay } from "../lib/paper-trading/replay.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const json = (x: unknown) =>
  `${JSON.stringify(x, (_, v: unknown) => (typeof v === "bigint" ? Number(v) / 1e6 : v), 2)}\n`;

async function main(): Promise<void> {
  const out = arg("out", "../paper-replay");
  const to = Date.parse(arg("to", new Date().toISOString()));
  if (!Number.isFinite(to)) throw new Error("to= must be an ISO time");
  const runId = process.env["GITHUB_RUN_ID"] ?? "local";
  mkdirSync(out, { recursive: true });
  const r = await replay(db, readReplayConfig(), to);
  writeFileSync(join(out, "replay-report.md"), renderReplay(r, runId));
  writeFileSync(join(out, "replay-report.json"), json(r));
  console.log(
    json({
      planned: r.planned,
      skipped: r.skipped,
      fills: r.fills,
      verdict: r.optimism.verdict,
      all: r.optimism.all,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
