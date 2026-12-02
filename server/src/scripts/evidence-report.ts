/**
 * Task 007 — writes one evidence run (rehearsal or vault): report.md with
 * coverage and calibration, verdicts with raw and FDR-adjusted p-values,
 * playoffs, the segment map and the illustrative economic check; run.json
 * with every number, the configuration and the frozen code hashes.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { adjustFamily } from "../lib/evidence/family.ts";
import {
  coverageTable,
  economicTable,
  playoffTable,
  verdictTable,
} from "../lib/evidence/report-md.ts";
import { segmentTable } from "../lib/evidence/segment-md.ts";
import type { Evaluation } from "./evidence-shared.ts";

export interface RunMeta {
  runId: string;
  title: string;
  intro: string;
  minN: number;
  config: Record<string, unknown>;
}

/** @returns the run directory */
export function writeEvidenceRun(root: string, meta: RunMeta, e: Evaluation): string {
  const adjusted = adjustFamily(e.lines, meta.minN);
  const out = join(root, meta.runId);
  mkdirSync(out, { recursive: true });
  const md = [
    `# ${meta.title} (run ${meta.runId})`,
    ``,
    meta.intro,
    ``,
    `## Verdicts (regular season; one Benjamini–Hochberg family of ${String(adjusted.length * 3)} tests)`,
    ``,
    verdictTable(e.lines, adjusted),
    ``,
    `## Coverage and calibration`,
    ``,
    coverageTable(e.lines),
    ``,
    `## Playoffs (described only)`,
    ``,
    playoffTable(e.lines),
    ``,
    `## Where each candidate adds information, and where the market is more reliable`,
    ``,
    segmentTable(e.cells),
    ``,
    `## Economic check — illustrative only, never evidence of an edge`,
    ``,
    `Kickoff − 1 h forecasts, flat one-unit stakes at the closing moneyline (vig included), a bet when the expected profit after fees exceeds 3% of the stake.`,
    ``,
    economicTable(e.economic),
    ``,
  ].join("\n");
  writeFileSync(join(out, "report.md"), md);
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ schema: "evidence-run/1", runId: meta.runId, createdAt: new Date().toISOString(), config: meta.config, minN: meta.minN, lines: e.lines.map((l, i) => ({ ...l, adjusted: adjusted[i] })), segmentMap: e.cells, economic: e.economic }, null, 2)}\n`,
  );
  return out;
}
