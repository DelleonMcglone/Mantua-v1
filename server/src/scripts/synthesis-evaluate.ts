/**
 * Task 008 — evaluate the synthesis engine and register its production
 * versions.
 *
 *   npm run synthesis:evaluate -w @mantua/server -- [data=<nflverse cache dir>]
 *
 * Builds Task 007's development forecasts (2021–2025, walk-forward), reads
 * the Task 007 vault verdicts for the gate, runs the method study and the
 * nested walk-forward evaluation at both decision times, checks 2025
 * against the decision-time market when the database has it, registers
 * the production version per decision time (fitted on 2021–2025, serving
 * 2026) and writes docs/benchmarks/synthesis-008-<date>/ and
 * docs/synthesis/registry.json.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEV_SETUP } from "../lib/vault/frozen.ts";
import { register } from "../lib/synthesis/registry.ts";
import type { VerdictLine } from "../lib/synthesis/gate.ts";
import { RUN_SCHEMA, type ModeRun } from "../lib/synthesis/report-types.ts";
import { errorText } from "../lib/error-text.ts";
import { build, MODES } from "./evidence-shared.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { decisionMarkets } from "./synthesis-market.ts";
import { evaluateMode, FINAL } from "./synthesis-mode.ts";
import { readRegistry, toModeRun, writeAll } from "./synthesis-write.ts";

const REPO = resolve(import.meta.dirname, "..", "..", "..");
export const GATE_REPORT = "docs/benchmarks/vault-007-2026-11-19/run.json";
export const REGISTRY_PATH = resolve(REPO, "docs/synthesis/registry.json");

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  const opts = { seed: 20261119, resamples: 2000, bootResamples: 200 };
  const report = JSON.parse(readFileSync(resolve(REPO, GATE_REPORT), "utf8")) as {
    runId: string;
    lines: VerdictLine[];
  };
  const built = await build(await loadModelData(dir), DEV_SETUP);
  const dm = await decisionMarkets(built, FINAL);
  console.log(`decision-time market: ${dm.note}`);
  let registry = readRegistry(REGISTRY_PATH);
  const modes: ModeRun[] = [];
  for (const mode of MODES) {
    const r = evaluateMode({
      built,
      mode,
      lines: report.lines,
      reportId: report.runId,
      decisionMarket: dm.maps ? dm.maps[mode] : null,
      opts,
    });
    const reg = register(registry, r.production, true);
    registry = reg.registry;
    for (const s of reg.swings)
      console.log(
        `weight swing at ${r.decision}: ${s.model} ${String(s.from)} → ${String(s.to)} (${s.kind})`,
      );
    modes.push(toModeRun(r, reg.version.id));
    console.log(
      `${r.decision}: chosen ${r.study.choice.chosen}; production ${reg.version.id} (${reg.version.method})`,
    );
  }
  const createdAt = new Date().toISOString();
  const runId = `synthesis-008-${createdAt.slice(0, 10)}`;
  const out = resolve(REPO, "docs/benchmarks", runId);
  writeAll(
    out,
    {
      schema: RUN_SCHEMA,
      runId,
      createdAt,
      gateReport: GATE_REPORT,
      opts,
      decisionMarket: dm.note,
      modes,
    },
    REGISTRY_PATH,
    registry,
  );
  console.log(`written: ${out}`);
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
