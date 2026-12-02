/**
 * Task 011 — the static integrity audit: everything checkable from the
 * repo and git, written to docs/benchmarks/gate-011-<date>/static-audit.json.
 *
 *   npm run gate:audit -w @mantua/server
 *
 * The run registry scanned for vault seasons outside the vault run; the
 * vault access log; each plan's commit time against the creation time of
 * every run it governs; the FDR families of the vault and rehearsal runs
 * recomputed with an independent Benjamini–Hochberg and every verdict
 * re-derived; the frozen model-code hashes against the code now.
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fdrAudit, type EvidenceRun } from "../lib/gate/fdr-audit.ts";
import { preregistered } from "../lib/gate/prereg.ts";
import { vaultSeasonUses } from "../lib/gate/registry-scan.ts";
import { checkVaultLog, type LogEntry } from "../lib/gate/vault-log.ts";
import { manifest, readFrozen, REPO } from "./vault-deps.ts";

const BENCH = resolve(REPO, "docs/benchmarks");
const commitMs = (c: string) =>
  Number(
    execFileSync("git", ["show", "-s", "--format=%ct", c], { cwd: REPO, encoding: "utf8" }).trim(),
  ) * 1000;

function runFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? runFiles(p) : n === "run.json" ? [p] : [];
  });
}

const read = (p: string) => JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;
const createdMs = (dir: string) => Date.parse(String(read(join(BENCH, dir, "run.json")).createdAt));

function main(): void {
  const files = runFiles(BENCH);
  const runs = files.map((f) => {
    const j = read(f);
    const id = relative(BENCH, f).replace(/\/run\.json$/, "");
    return { runId: id, config: id.startsWith("vault-007") ? j.config : j };
  });
  const registry = {
    runs: runs.length,
    vaultSeasonUses: vaultSeasonUses(
      runs,
      runs
        .filter((r) => /^vault-007-(reproduction-)?\d{4}-\d{2}-\d{2}$/.test(r.runId))
        .map((r) => r.runId),
    ),
  };
  const log = readFileSync(resolve(REPO, "docs/vault/access-log.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as LogEntry);
  const vault = checkVaultLog(log);
  const explain = [
    "explain-009-2026-11-20",
    "explain-009-2026-11-20/preregistered-rules",
    "explain-009-2026-11-20/revision-1",
  ];
  const prereg = [
    preregistered({ name: "007 evaluation plan (6932af7)", commitMs: commitMs("6932af7") }, [
      { runId: "vault-007-2026-11-19", createdMs: createdMs("vault-007-2026-11-19") },
      { runId: "vault opening", createdMs: Date.parse(log[0].at) },
    ]),
    preregistered({ name: "008 synthesis rules (ef1caff)", commitMs: commitMs("ef1caff") }, [
      { runId: "synthesis-008-2026-11-20", createdMs: createdMs("synthesis-008-2026-11-20") },
    ]),
    preregistered(
      { name: "009 attribution and classification rules (63cfdc5)", commitMs: commitMs("63cfdc5") },
      explain.map((r) => ({ runId: r, createdMs: createdMs(r) })),
    ),
    preregistered({ name: "010 promotion criteria (e1af1d4)", commitMs: commitMs("e1af1d4") }, []),
  ];
  const fdr = Object.fromEntries(
    ["vault-007-2026-11-19", "rehearsal-007-2026-11-19"].map((r) => [
      r,
      fdrAudit(read(join(BENCH, r, "run.json")) as unknown as EvidenceRun),
    ]),
  );
  const frozen = readFrozen();
  const now = manifest();
  const hashes = Object.fromEntries(
    (["task-004-005", "task-003"] as const).map((f) => [
      f,
      {
        frozen: frozen.families[f].hash,
        now: now.families[f].hash,
        same: frozen.families[f].hash === now.families[f].hash,
      },
    ]),
  );
  const out = resolve(BENCH, `gate-011-${new Date().toISOString().slice(0, 10)}`);
  mkdirSync(out, { recursive: true });
  const audit = {
    schema: "gate-static-audit/1",
    createdAt: new Date().toISOString(),
    gitHead: execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim(),
    registry,
    vault: { ...vault, log },
    prereg,
    fdr,
    frozenHashes: hashes,
  };
  writeFileSync(join(out, "static-audit.json"), `${JSON.stringify(audit, null, 2)}\n`);
  console.log(
    `registry: ${String(registry.runs)} runs, vault-season uses outside the vault run: ${String(registry.vaultSeasonUses.length)}`,
  );
  console.log(
    `vault log: ${vault.pass ? "pass" : "FAIL"} (${String(vault.evaluations)} evaluation, ${String(vault.reproductions)} reproduction) ${vault.problems.join("; ")}`,
  );
  for (const p of prereg)
    console.log(
      `prereg ${p.plan}: ${p.pass ? "pass" : "FAIL"} (${String(p.runs)} runs) ${p.late.join(", ")}`,
    );
  for (const [r, a] of Object.entries(fdr))
    console.log(
      `fdr ${r}: ${a.pass ? "pass" : "FAIL"} verdict family ${String(a.verdictFamily.size)} max |Δq| ${a.verdictFamily.maxDiff.toExponential(1)}, segment family ${String(a.segmentFamily.size)} max |Δq| ${a.segmentFamily.maxDiff.toExponential(1)}; mismatches ${String(a.verdictMismatches.length + a.segmentMismatches.length)}`,
    );
  for (const [f, h] of Object.entries(hashes))
    console.log(`frozen ${f}: ${h.same ? "unchanged" : "CHANGED"} (${h.frozen})`);
  console.log(`written: ${out}`);
}

main();
