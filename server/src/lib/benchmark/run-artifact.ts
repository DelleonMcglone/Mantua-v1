/**
 * Task 002 (D-153) — the versioned, machine-readable record of a run: an
 * id derived from what went in (config, model versions, data version), the
 * declared split, and every number the report prints, written beside the
 * report so later runs can be diffed. Pure apart from the write.
 */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ModelEvaluation } from "./run.ts";

export interface DataVersion {
  /** Rows in consensus_probabilities for the test seasons. */
  consensusRows: number;
  /** Latest snapshot time among them, ISO. */
  latestAsOf: string | null;
  fetches: number;
  provider: string;
}

export interface RunArtifact {
  runId: string;
  createdAt: string;
  task: "002-market-consensus-benchmark";
  seasons: { train: number[]; test: number[] };
  decision: ModelEvaluation["config"]["decision"];
  data: DataVersion;
  evaluations: Omit<ModelEvaluation, "games">[];
}

/** A short id: the day plus a hash of config, versions and data. */
export function buildRunId(
  createdAt: Date,
  evaluations: readonly ModelEvaluation[],
  data: DataVersion,
): string {
  const h = createHash("sha256");
  for (const e of evaluations) {
    h.update(`${e.model.source}@${e.model.version}|${e.market.source}@${e.market.version}|`);
    h.update(JSON.stringify(e.config));
  }
  h.update(JSON.stringify(data));
  return `${createdAt.toISOString().slice(0, 10)}-${h.digest("hex").slice(0, 8)}`;
}

export function buildArtifact(
  createdAt: Date,
  evaluations: readonly ModelEvaluation[],
  data: DataVersion,
): RunArtifact {
  const first = evaluations.length > 0 ? evaluations[0] : undefined;
  return {
    runId: buildRunId(createdAt, evaluations, data),
    createdAt: createdAt.toISOString(),
    task: "002-market-consensus-benchmark",
    seasons: {
      train: first?.config.split.trainSeasons ?? [],
      test: first?.config.split.testSeasons ?? [],
    },
    decision: first?.config.decision ?? { kind: "offset", hoursBefore: 1 },
    data,
    evaluations: evaluations.map(({ games: _games, ...rest }) => rest),
  };
}

/** Write run.json, report.md and the SVGs under `<root>/<runId>/`; returns the directory. */
export function writeRun(
  root: string,
  artifact: RunArtifact,
  markdown: string,
  svgs: Readonly<Record<string, string>>,
): string {
  const dir = join(root, artifact.runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "run.json"), `${JSON.stringify(artifact, null, 2)}\n`);
  writeFileSync(join(dir, "report.md"), markdown);
  for (const [name, svg] of Object.entries(svgs)) writeFileSync(join(dir, name), svg);
  return dir;
}
