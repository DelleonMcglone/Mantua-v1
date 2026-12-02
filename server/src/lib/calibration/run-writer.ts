/**
 * Task 006 — writes one scorecard run to a directory: report.md (title,
 * intro, the comparison, any extra sections, then one section per
 * scorecard), run.json (schema "calibration-run/1": the run's provenance,
 * the comparison and every scorecard) and two SVG charts per scorecard.
 * The run id is the date plus a hash of the configuration, so the same
 * configuration on the same day writes to the same place.
 */

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comparisonMd, comparisonRows } from "./comparison.ts";
import { scorecardMd } from "./scorecard-md.ts";
import { reliabilitySvg, rollingSvg } from "./scorecard-svg.ts";
import { SCORECARD_SCHEMA, type Scorecard } from "./scorecard-types.ts";

export const RUN_SCHEMA = "calibration-run/1";

const slug = (c: Scorecard) =>
  `${c.meta.forecaster}-${c.meta.decision}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export interface RunSpec {
  prefix: string;
  title: string;
  intro: string;
  extraSections?: string[];
  provenance: Record<string, unknown>;
  /** Further machine-readable results stored in run.json under `extra`. */
  extra?: Record<string, unknown>;
  seed: number;
  resamples: number;
}

/** @returns the directory written */
export function writeRun(
  outRoot: string,
  spec: RunSpec,
  cards: readonly Scorecard[],
  now = new Date(),
): string {
  const config = JSON.stringify({
    schema: SCORECARD_SCHEMA,
    seed: spec.seed,
    resamples: spec.resamples,
    provenance: spec.provenance,
    cards: cards.map(slug),
  });
  const runId = `${spec.prefix}-${now.toISOString().slice(0, 10)}-${createHash("sha256").update(config).digest("hex").slice(0, 8)}`;
  const out = join(outRoot, runId);
  mkdirSync(out, { recursive: true });
  const rows = comparisonRows(cards);
  const sections = cards.map((c) => {
    const charts = {
      fixed: `${slug(c)}-reliability-fixed.svg`,
      quantile: `${slug(c)}-reliability-quantile.svg`,
      rolling: `${slug(c)}-rolling.svg`,
    };
    writeFileSync(join(out, charts.fixed), reliabilitySvg(c, "fixed"));
    writeFileSync(join(out, charts.quantile), reliabilitySvg(c, "quantile"));
    writeFileSync(join(out, charts.rolling), rollingSvg(c));
    return scorecardMd(c, charts);
  });
  const md = [
    `# ${spec.title} (run ${runId})`,
    ``,
    `${now.toISOString()}. ${spec.intro}`,
    ``,
    `## Comparison`,
    ``,
    comparisonMd(rows),
    ``,
    ...(spec.extraSections ?? []),
    `## Scorecards`,
    ``,
    ...sections,
  ].join("\n");
  writeFileSync(join(out, "report.md"), md);
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ schema: RUN_SCHEMA, scorecardSchema: SCORECARD_SCHEMA, runId, createdAt: now.toISOString(), seed: spec.seed, resamples: spec.resamples, provenance: spec.provenance, comparison: rows, extra: spec.extra ?? {}, scorecards: cards }, null, 2)}\n`,
  );
  return out;
}

/** The newest run directory under `root` whose name starts with `prefix`; its run.json path. */
export function latestRun(root: string, prefix: string): string | null {
  const runs = readdirSync(root)
    .filter((d) => d.startsWith(prefix))
    .sort();
  const last = runs.at(-1);
  return last ? join(root, last, "run.json") : null;
}
