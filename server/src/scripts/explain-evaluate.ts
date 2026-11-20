/**
 * Task 009 — evaluate the explanation layer on out-of-sample data.
 *
 *   npm run explain:evaluate -w @mantua/server -- [data=<nflverse cache dir>]
 *
 * Rebuilds every model's terms on Task 007's development forecasts
 * (walk-forward, 2021–2025) at both decision times; explains each game
 * against (A) the closing line 2021–2024, (B) the decision-time consensus
 * 2025, and (C) 2025's kickoff − 24 h forecasts at kickoff − 1 h (where
 * information timing can fire); checks every attribution sum; builds the
 * track record from out-of-sample rows; checks every 2025 summary for
 * faithfulness; writes docs/benchmarks/explain-009-<date>/ with the
 * hand-check sample.
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { untraceable } from "../lib/explain/faithful.ts";
import { reportMd, type ExplainRun } from "../lib/explain/report-md.ts";
import { trackRecord } from "../lib/explain/track-record.ts";
import { explanationVersion } from "../lib/explain/version.ts";
import { DEV_PLAN } from "../lib/models/model-series.ts";
import type { VerdictLine } from "../lib/synthesis/gate.ts";
import { errorText } from "../lib/error-text.ts";
import { LABEL } from "./evidence-shared.ts";
import { buildTerms } from "./explain-build.ts";
import { explanationFor } from "./explain-case.ts";
import { snapshots } from "./explain-market.ts";
import { allCases, STALE } from "./explain-cases.ts";
import { recordRows } from "./explain-record.ts";
import { handSample, recheck } from "./explain-handcheck.ts";
import { checks, labelCounts } from "./explain-validate.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { readRegistry, REGISTRY_PATH } from "./synthesis-write.ts";

const REPO = resolve(import.meta.dirname, "..", "..", "..");
const TESTS = [2021, 2022, 2023, 2024, 2025];
const GATE_REPORT = "docs/benchmarks/vault-007-2026-11-19/run.json";

async function main(): Promise<void> {
  const data = await loadModelData(resolve(arg("data", "../.nflverse-cache")));
  const gate = JSON.parse(readFileSync(resolve(REPO, GATE_REPORT), "utf8")) as {
    lines: VerdictLine[];
  };
  const registry = readRegistry(REGISTRY_PATH);
  const version = explanationVersion();
  const opts = { seed: 20261120, resamples: 2000, minGames: 30 };
  const t003 = { trainSeasons: [2016, 2017, 2018], calibrationSeasons: [2019, 2020] };
  const b = {
    report: await buildTerms(data, "report", TESTS, DEV_PLAN, t003),
    inactives: await buildTerms(data, "inactives", TESTS, DEV_PLAN, t003),
  };
  const snaps = await snapshots(data.ctx.games.filter((g) => g.season === 2025));
  console.log(`snapshots: ${snaps.note}`);
  const cases = allCases(data, b, snaps);
  const { rows, inSample } = recordRows(cases);
  const cells = trackRecord(rows, opts);
  const synFor = (d: string) => {
    const id = registry.production[d === STALE ? LABEL.inactives : d];
    const v = registry.versions.find((x) => x.id === id);
    if (!v) throw new Error(`no synthesis version for ${d}`);
    return v;
  };
  const exps = cases
    .filter((c) => c.season === 2025)
    .map((c) =>
      explanationFor(c, {
        verdicts: gate.lines,
        verdictDecision: c.decision === STALE ? LABEL.report : c.decision,
        synthesis: synFor(c.decision),
        cells,
        version,
      }),
    );
  const unfaithful = exps.flatMap((e) =>
    untraceable(e.summary, e).map((x) => `${e.gameId} ${e.decision}: ${x}`),
  );
  const advice: Record<string, number> = {};
  for (const e of exps) advice[e.advice] = (advice[e.advice] ?? 0) + 1;
  const byId = (mode: "report" | "inactives") =>
    new Map(b[mode].series.rows.map((r) => [r.gameId, r]));
  const rowsBy = { report: byId("report"), inactives: byId("inactives") };
  const prevPath = arg("previous", "");
  const prev = prevPath
    ? (JSON.parse(readFileSync(resolve(prevPath), "utf8")) as {
        set: string;
        gameId: string;
        model: string;
        market: number;
      }[])
    : [];
  const hand = handSample(
    cases.filter((c) => c.season === 2025),
    rowsBy,
    4,
    new Set(prev.map((p) => p.gameId)),
  );
  const again = recheck(cases, rowsBy, prev);
  const createdAt = new Date().toISOString();
  const runId = `explain-009-${createdAt.slice(0, 10)}`;
  const run: ExplainRun = {
    schema: "explain-run/1",
    runId,
    createdAt,
    version,
    synthesis: registry.production,
    opts,
    snapshots: snaps.note,
    checks: checks(cases),
    labels: labelCounts(cases),
    inSampleLeftOut: inSample,
    recordRows: rows.length,
    cells,
    summaries: exps.length,
    unfaithful,
    advice,
    examples: exps.filter((e) => e.models.some((m) => m.classification.material)).slice(0, 3),
  };
  const out = resolve(REPO, "docs/benchmarks", runId);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
  writeFileSync(join(out, "hand-check.json"), `${JSON.stringify(hand, null, 2)}\n`);
  if (again.length)
    writeFileSync(join(out, "hand-check-recheck.json"), `${JSON.stringify(again, null, 2)}\n`);
  writeFileSync(join(out, "report.md"), `${reportMd(run)}\n`);
  console.log(
    `written: ${out}; ${String(unfaithful.length)} unfaithful summaries of ${String(exps.length)}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
