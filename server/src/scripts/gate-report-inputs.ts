/**
 * Task 011 — loads the committed run files the Stage 1 report and the
 * eligibility list are built from, each tagged with its run id and its
 * path relative to docs/. Reads only; nothing is recomputed except the
 * full (uncapped) comparison of the vault reproduction with the original.
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compareRuns } from "../lib/gate/compare-runs.ts";
import { reproductionSummary } from "../lib/gate/reproduction-summary.ts";
import { exclusionsFrom, MODE_OF, type LookaheadPair } from "../lib/gate/exclusions.ts";
import type { DevCalibration, Favourites } from "../lib/gate/report-calibration.ts";
import type { DevModels } from "../lib/gate/report-dev.ts";
import type { ExtraRun } from "../lib/gate/report-extra.ts";
import type { GateAudits } from "../lib/gate/report-integrity.ts";
import type { ProdAudit, Prospective } from "../lib/gate/report-status.ts";
import type { ExplainCell, Source, VaultRun } from "../lib/gate/report-types.ts";
import { REPO } from "./vault-deps.ts";

export const DOCS = resolve(REPO, "docs");
export const GATE = "benchmarks/gate-011-2026-11-21";

const read = (rel: string): unknown => JSON.parse(readFileSync(resolve(DOCS, rel), "utf8"));
/** A run file's JSON with its run id and path; the caller names its shape. */
const at = (runId: string, rel: string) => ({ ...(read(rel) as object), runId, path: rel });

const VAULT = "benchmarks/vault-007-2026-11-19/run.json";
const REPRO = "benchmarks/vault-007-reproduction-2026-11-21/run.json";

type LookPair = LookaheadPair & { models: unknown[]; stratum?: string | null };

/** Review finding 3 — the stratified extended look-ahead run, if it has been made. */
function extendedLookahead() {
  const rel = `${GATE}/lookahead-extended.json`;
  if (!existsSync(resolve(DOCS, rel))) return undefined;
  const { pairs } = read(rel) as { pairs: LookPair[] };
  const key = (p: LookPair) => `${MODE_OF[p.decision] ?? p.decision}, ${p.stratum ?? "—"}`;
  const byStratum = [...new Set(pairs.map(key))]
    .sort()
    .map((k) => {
      const at = pairs.filter((p) => key(p) === k);
      const changed = at.filter((p) => p.failed.length).length;
      return `${k}: ${String(changed)} of ${String(at.length)} pairs changed`;
    })
    .join("; ");
  return {
    runId: "gate-011 extended look-ahead audit",
    path: rel,
    pairs: pairs.length,
    checks: pairs.reduce((s, p) => s + p.models.length, 0),
    failures: pairs.reduce((s, p) => s + p.failed.length, 0),
    byStratum,
    exclusions: exclusionsFrom(pairs),
  };
}

export function loadInputs() {
  const vault = at("vault-007-2026-11-19", VAULT) as (VaultRun & {
    config: { frozen: { name: string; version: string }[] };
  }) &
    Source;
  const look = at("gate-011 look-ahead audit", `${GATE}/lookahead.json`) as {
    pairs: LookPair[];
    synthesis: { pass: boolean }[];
  } & Source;
  const diffs = compareRuns(
    read(VAULT),
    read(REPRO),
    ["runId", "createdAt", "rerunReason"],
    1e-12,
    Infinity,
  );
  const explain = at("explain-009-2026-11-20", "benchmarks/explain-009-2026-11-20/run.json") as {
    cells: ExplainCell[];
  } & Source;
  const synthesis = at(
    "synthesis-008-2026-11-20",
    "benchmarks/synthesis-008-2026-11-20/run.json",
  ) as { modes: { decision: string; productionId: string }[] } & Source;
  const prod = at(
    "gate-011 production audit (GitHub run 44843184897)",
    `${GATE}/prod/prod-audit.json`,
  ) as (ProdAudit & {
    lifecycle: { models: { model: string; version: string; state: string }[] };
  }) &
    Source;
  const audits: GateAudits = {
    static: at("gate-011 static audit", `${GATE}/static-audit.json`) as GateAudits["static"],
    lookahead: {
      runId: look.runId,
      path: look.path,
      pairs: look.pairs.length,
      checks: look.pairs.reduce((s, p) => s + p.models.length, 0),
      failures: look.pairs.reduce((s, p) => s + p.failed.length, 0),
      synthesis: { n: look.synthesis.length, pass: look.synthesis.filter((x) => x.pass).length },
    },
    reproduction: {
      runId: "vault-007-reproduction-2026-11-21",
      path: `${GATE}/reproduction-diffs.json`,
      ...reproductionSummary(diffs, vault),
    },
    preregNotes: {
      "007":
        "; the commit is 9 s before the vault opened by its local committer date, and was first pushed 22 min after the opening (GitHub push events)",
      "009": "; formal only: the final rules were revised twice after the first hand check",
    },
  };
  const ext = extendedLookahead();
  if (ext) audits.extended = ext;
  return {
    vault,
    reproDiffs: diffs,
    exclusions: exclusionsFrom([
      ...look.pairs,
      ...(ext ? (read(ext.path) as { pairs: LookPair[] }).pairs : []),
    ]),
    explain,
    synthesis,
    prod,
    audits,
    prospective: at(
      "prospective-2026-11-21 (production)",
      `${GATE}/prod/prospective-2026-11-21/run.json`,
    ) as Prospective & Source,
    power: at("power-007-2026-11-19", "benchmarks/power-007-2026-11-19/run.json") as Source & {
      remaining2026: number;
      counts: { label: string; n: number }[];
    },
    dev: at(
      "calibration-2026-11-17-3efd2cc7",
      "benchmarks/calibration-2026-11-17-3efd2cc7/run.json",
    ) as DevCalibration & Source,
    favourites: at(
      "favourites-2026-11-17-18581",
      "benchmarks/favourites-2026-11-17-18581/run.json",
    ) as Favourites & Source,
    devModels: at(
      "models-2026-11-17-18581",
      "benchmarks/models-2026-11-17-18581/run.json",
    ) as DevModels & Source,
    extra: vault as unknown as ExtraRun,
  };
}

export type Inputs = ReturnType<typeof loadInputs>;
