/**
 * Task 030 — one research run in production: the agent reads the approved
 * sources for the slate (games in the next week) or one game, and the
 * runtime records findings, conflicts, summaries and rule actions in the
 * insert-only research tables. Writes `research-run.json` and `.md`.
 *
 *   npm run research:run -w @mantua/server -- out=../research-run
 *   npm run research:run -w @mantua/server -- out=../research-run game=2026_12_WAS_ARI
 *
 * Needs ANTHROPIC_API_KEY; SPORTRADAR_API_KEY is optional (its feeds
 * answer with an error to the agent when unset). In production it runs
 * through `.github/workflows/research-agents.yml`, behind the owner's
 * RESEARCH_AGENTS switch. Nothing here changes a model input or places
 * an order.
 */

import Anthropic from "@anthropic-ai/sdk";
import { guardInference } from "../lib/inference-gate/gate.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { liveRun } from "../lib/research/live.ts";
import { renderRun } from "../lib/research/render.ts";
import { runResearch } from "../lib/research/run.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set: the research agent cannot run");
  const anthropic = guardInference(new Anthropic({ apiKey }), {
    destination: "anthropic",
    surface: "research",
  });
  const now = Date.now();
  const season = Number(arg("season", String(new Date(now - 60 * 86_400_000).getUTCFullYear())));
  const env = {
    sportradarKey: process.env["SPORTRADAR_API_KEY"] ?? null,
    sportradarAccess:
      process.env["SPORTRADAR_ENV"] === "production" ? ("production" as const) : ("trial" as const),
    season,
  };
  const game = arg("game", "") || null;
  const { deps, scope } = await liveRun(
    db,
    { create: (p) => anthropic.messages.create(p) },
    env,
    now,
    game,
  );
  const report = await runResearch(db, deps, scope);
  const out = arg("out", "../research-run");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "research-run.json"), JSON.stringify(report, null, 2));
  writeFileSync(join(out, "research-run.md"), renderRun(report).join("\n"));
  console.log(
    `research run ${report.runId}: ${report.status} — ${report.detail}; ${String(report.newVersions.length)} new finding versions, ${String(report.rejected.length)} rejected, ${String(report.actions.length)} actions`,
  );
  if (report.status !== "ok") throw new Error(`the run ended ${report.status}: ${report.detail}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
