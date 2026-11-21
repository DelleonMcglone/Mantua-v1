/**
 * Task 007 — the one evaluation of the historical vault (2006–2009),
 * under the committed plan docs/evaluation-plan-007.md.
 *
 *   npm run vault:evaluate -w @mantua/server -- [data=<nflverse cache dir>] [rerunReason="<documented evaluation-code bug>"] [reproduce="<why>"]
 *
 * Refuses unless the plan is committed and unchanged, the source tree is
 * committed, and the models' code still matches the frozen manifest. The
 * vault opens once (a second run needs a documented evaluation-code bug,
 * which is logged). Every model is fitted on 2001–2005 only and forecasts
 * the vault unchanged; the market + model blends are fitted on the
 * development seasons. Writes docs/benchmarks/vault-007-<date>/. With
 * reproduce=, a logged reproduction (Task 011): the same evaluation, written
 * to vault-007-reproduction-<date>/ and compared number by number with the
 * original run (comparison.json); it decides nothing.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { openVault, PLAN_ID } from "../lib/vault/access.ts";
import { compareRuns } from "../lib/gate/compare-runs.ts";
import { DEV_SETUP, VAULT_SETUP } from "../lib/vault/frozen.ts";
import { closingOdds } from "../lib/models/closing-market.ts";
import { build, evaluate } from "./evidence-shared.ts";
import { writeEvidenceRun } from "./evidence-report.ts";
import { loadModelData } from "./models-data.ts";
import { arg } from "./odds-shared.ts";
import { dirtySource, manifest, readFrozen, REPO, vaultDeps } from "./vault-deps.ts";

/** Task 011 — compare a reproduction with the original vault run; writes comparison.json. */
function reproductionNote(out: string): string {
  const read = (d: string) => JSON.parse(readFileSync(join(d, "run.json"), "utf8")) as unknown;
  const original = resolve(REPO, "docs/benchmarks/vault-007-2026-11-19");
  const diffs = compareRuns(read(original), read(out), ["runId", "createdAt", "rerunReason"]);
  writeFileSync(
    join(out, "comparison.json"),
    `${JSON.stringify({ original: "vault-007-2026-11-19", differences: diffs, identical: diffs.length === 0 }, null, 2)}\n`,
  );
  console.log(
    diffs.length
      ? `reproduction differs: ${diffs.join("; ")}`
      : "reproduction identical to vault-007-2026-11-19",
  );
  return diffs.length
    ? `; reproduction differs (${String(diffs.length)} fields)`
    : "; reproduction identical to the original";
}

async function main(): Promise<void> {
  const dir = resolve(arg("data", "../.nflverse-cache"));
  if (dirtySource())
    throw new Error("server/src has uncommitted changes; the vault runs only on committed code");
  const frozen = readFrozen();
  const now = manifest();
  for (const f of ["task-004-005", "task-003"] as const)
    if (frozen.families[f].hash !== now.families[f].hash)
      throw new Error(`model code changed since the freeze (${f})`);
  const rerun = arg("rerunReason", "");
  const reproduce = arg("reproduce", "");
  const access = openVault(
    reproduce
      ? { planId: PLAN_ID, purpose: "reproduction", reason: reproduce }
      : { planId: PLAN_ID, purpose: "evaluation", ...(rerun ? { rerunReason: rerun } : {}) },
    vaultDeps,
  );
  try {
    const dev = await build(await loadModelData(dir), DEV_SETUP);
    const vaultData = await loadModelData(dir, 2009, {
      first: 1999,
      pbpFrom: 1999,
      statsFrom: 1999,
      injuriesFrom: 2009,
      snapsFrom: 2010,
      access,
    });
    const vault = await build(vaultData, VAULT_SETUP);
    const odds = closingOdds(readFileSync(join(dir, "games.csv"), "utf8"), access);
    const opts = { seed: 20261116, resamples: 2000 };
    const e = evaluate(vault, dev, odds, opts);
    const runId = `vault-007-${reproduce ? "reproduction-" : ""}${access.openedAt.slice(0, 10)}`;
    const out = writeEvidenceRun(
      resolve(REPO, "docs/benchmarks"),
      {
        runId,
        title: "Task 007 — the historical vault, evaluated once (2006–2009)",
        intro: `Pre-registered plan ${PLAN_ID} (docs/evaluation-plan-007.md). Vault opened ${access.openedAt}. Every candidate fitted on 2001–2005 only and frozen (docs/vault/frozen.json); the market is the nflverse closing line, no vig; market + model blends fitted on 2021–2025 walk-forward forecasts. Seed ${String(opts.seed)}, ${String(opts.resamples)} bootstrap resamples.${rerun ? ` Re-run for a documented evaluation-code bug: ${rerun}.` : ""}`,
        minN: 200,
        config: {
          plan: PLAN_ID,
          vault: VAULT_SETUP,
          dev: DEV_SETUP,
          opts,
          frozen: frozen.candidates,
          rerunReason: rerun || null,
        },
      },
      e,
    );
    const note = reproduce ? reproductionNote(out) : "";
    access.complete(`report written to ${out.slice(REPO.length + 1)}${note}`);
    console.log(`written: ${out}`);
  } catch (err) {
    access.complete(`failed: ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  });
