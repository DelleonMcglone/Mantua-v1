/**
 * Task 009 — the weekly slate for the current season, explained as of now.
 *
 *   npm run explain:slate -w @mantua/server -- [data=<nflverse cache dir>] [week=<n>] [run=<explain run dir>]
 *
 * Refreshes the season's files, rebuilds every model's terms for the
 * season (fitted on every season before it, the kickoff − 24 h
 * configuration, using only data that exists now), reads the consensus as
 * of now from the database, and explains every unplayed game of the week:
 * comparison, attribution, labels, the track record from the latest
 * explain run, the synthesis from the production version, and the
 * summary. Writes docs/benchmarks/slate-009-<season>-w<week>/.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { OFFSET_MS } from "../lib/adjust/features.ts";
import { slate } from "../lib/explain/slate.ts";
import type { ExplainRun } from "../lib/explain/report-md.ts";
import { explanationVersion } from "../lib/explain/version.ts";
import { DEV_PLAN } from "../lib/models/model-series.ts";
import { consensusAsOf } from "../lib/odds/as-of.ts";
import type { VerdictLine } from "../lib/synthesis/gate.ts";
import { errorText } from "../lib/error-text.ts";
import { clearSeason, freshSchedule, seasonOf } from "./calibration-live-shared.ts";
import { LABEL } from "./evidence-shared.ts";
import { buildTerms } from "./explain-build.ts";
import { explanationFor } from "./explain-case.ts";
import { snapshots } from "./explain-market.ts";
import { casesFor, marketFits } from "./explain-sets.ts";
import { slateMd } from "./explain-slate-md.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { readRegistry, REGISTRY_PATH } from "./synthesis-write.ts";

const REPO = resolve(import.meta.dirname, "..", "..", "..");

function latestRun(): ExplainRun {
  const dir = resolve(REPO, "docs/benchmarks");
  const name = readdirSync(dir)
    .filter((d) => d.startsWith("explain-009-"))
    .sort()
    .at(-1);
  if (!name) throw new Error("no explain-009 run: run explain:evaluate first");
  return JSON.parse(readFileSync(join(dir, arg("run", name), "run.json"), "utf8")) as ExplainRun;
}

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const now = Date.now();
  const season = seasonOf(new Date(now));
  await freshSchedule(dir);
  clearSeason(dir, season);
  const data = await loadModelData(dir, season);
  const upcoming = data.ctx.games.filter((g) => g.season === season && g.kickoffMs > now);
  const week = Number(arg("week", String(Math.min(...upcoming.map((g) => g.week)))));
  const games = upcoming.filter((g) => g.week === week);
  const t003 = { trainSeasons: [2020, 2021, 2022], calibrationSeasons: [2023, 2024] };
  const b = await buildTerms(data, "report", [season], DEV_PLAN, t003);
  const snaps = await snapshots(games);
  if (!("points" in snaps)) throw new Error(`no consensus: ${snaps.note}`);
  const market = new Map(
    games.flatMap((g) => {
      const pt = consensusAsOf(snaps.points.get(g.gameId) ?? [], now);
      return pt ? [[g.gameId, pt.homeProb] as const] : [];
    }),
  );
  const ids = new Set(games.map((g) => g.gameId));
  const cases = casesFor({
    set: "live slate",
    decision: LABEL.report,
    ctx: data.ctx,
    rows: b.series.rows.filter((r) => ids.has(r.gameId)),
    terms: b.terms,
    seasons: [season],
    market,
    fits: marketFits(b.series.rows, data.closing, [season], 2016),
    checkUnconfirmedAtMs: OFFSET_MS.report,
    asOfOffsetMs: OFFSET_MS.report,
    modelOffsetMs: OFFSET_MS.report,
    asOfAt: now,
  });
  const run = latestRun();
  const registry = readRegistry(REGISTRY_PATH);
  const syn = registry.versions.find((v) => v.id === registry.production[LABEL.report]);
  if (!syn) throw new Error("no production synthesis version");
  const gate = JSON.parse(
    readFileSync(resolve(REPO, "docs/benchmarks/vault-007-2026-11-19/run.json"), "utf8"),
  ) as { lines: VerdictLine[] };
  const exps = cases.map((c) =>
    explanationFor(c, {
      verdicts: gate.lines,
      verdictDecision: LABEL.report,
      synthesis: syn,
      cells: run.cells,
      version: explanationVersion(),
    }),
  );
  const lines = slate(exps.map((e) => e.comparison));
  const out = resolve(REPO, "docs/benchmarks", `slate-009-${String(season)}-w${String(week)}`);
  mkdirSync(out, { recursive: true });
  const meta = {
    asOf: new Date(now).toISOString(),
    season,
    week,
    games: games.length,
    priced: market.size,
    snapshots: snaps.note,
    trackRecordRun: run.runId,
  };
  writeFileSync(
    join(out, "slate.json"),
    `${JSON.stringify({ ...meta, lines, explanations: exps }, null, 2)}\n`,
  );
  writeFileSync(join(out, "slate.md"), `${slateMd(meta, lines, exps)}\n`);
  console.log(
    `${String(games.length)} games in week ${String(week)}, ${String(market.size)} priced; written: ${out}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
