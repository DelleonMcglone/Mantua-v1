/**
 * Task 011 — the production integrity audit, read-only.
 *
 *   npm run gate:prod-audit -w @mantua/server -- [out=<dir>]
 *
 * Refuses to start unless the database session is read-only (the workflow
 * sets default_transaction_read_only). Checks the immutability and stamp
 * triggers of the live store and the lifecycle tables; that no live
 * forecast was recorded at or after its kickoff; every recorded (model,
 * version) against the frozen manifest and the lifecycle registry; the
 * applied migrations; the lifecycle log as replayed; and the shadow
 * evaluation run twice on two separate reads of the same data. Writes
 * prod-audit.json.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { compareRuns } from "../lib/gate/compare-runs.ts";
import { replay, servingOf } from "../lib/lifecycle/events.ts";
import { shadowEvaluation, type VaultLine } from "../lib/lifecycle/shadow-run.ts";
import { SLOT } from "../lib/lifecycle/slot-read.ts";
import { errorText } from "../lib/error-text.ts";
import { arg } from "./odds-shared.ts";
import { loadShadowData } from "./shadow-data.ts";
import { readFrozen, REPO } from "./vault-deps.ts";

const rows = async (q: string) => (await db.execute(sql.raw(q))).rows;

async function main(): Promise<void> {
  const ro = await rows("show transaction_read_only");
  if (ro[0]?.transaction_read_only !== "on")
    throw new Error(
      "refusing: the session is not read-only (set default_transaction_read_only=on)",
    );
  const triggers = await rows(
    `select c.relname as table, t.tgname as trigger, t.tgenabled as enabled from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relname in ('live_model_forecasts','live_model_outcomes','model_lifecycle_events','shadow_runs') order by 1, 2`,
  );
  const afterKickoff = await rows(
    "select count(*)::int as n from live_model_forecasts where recorded_at >= kickoff_at",
  );
  const versions = await rows(
    "select model, model_version, decision, count(*)::int as n, min(recorded_at) as first, max(recorded_at) as last from live_model_forecasts group by 1, 2, 3 order by 1, 3, 2",
  );
  const outcomes = await rows(
    "select count(*)::int as n, min(recorded_at) as first, count(home_won)::int as decided from live_model_outcomes",
  );
  const migrations = await rows(
    "select id, created_at from drizzle.__drizzle_migrations order by id desc limit 3",
  ).catch((e: unknown) => [{ error: errorText(e).split("\n")[0] }]);
  const runLog = await rows(
    "select count(*)::int as n, min(created_at) as first from shadow_runs",
  ).catch((e: unknown) => [{ error: errorText(e).split("\n")[0] }]);
  const frozen = new Set(readFrozen().candidates.map((c) => `${c.name}@${c.version}`));
  const a = await loadShadowData(db, SLOT);
  const r = replay(a.events);
  const registered = new Set(r.models.map((m) => `${m.model}@${m.version}`));
  const unmapped = versions
    .map((v) => `${String(v.model)}@${String(v.model_version)}`)
    .filter((k) => !frozen.has(k) && !registered.has(k));
  const vault = (
    JSON.parse(
      readFileSync(resolve(REPO, "docs/benchmarks/vault-007-2026-11-19/run.json"), "utf8"),
    ) as { lines: VaultLine[] }
  ).lines;
  const opts = { seed: 20261120, resamples: 500 };
  const now = Date.now();
  const e1 = shadowEvaluation({ slot: SLOT, ...a, vault, nowMs: now, opts });
  const b = await loadShadowData(db, SLOT);
  const e2 = shadowEvaluation({ slot: SLOT, ...b, vault, nowMs: now, opts });
  const shadowRerun = compareRuns(
    JSON.parse(JSON.stringify(e1)),
    JSON.parse(JSON.stringify(e2)),
    [],
    1e-12,
    50,
  );
  const out = resolve(arg("out", "../gate-prod-audit"));
  mkdirSync(out, { recursive: true });
  const serving = servingOf(r, SLOT);
  const report = {
    schema: "gate-prod-audit/1",
    createdAt: new Date().toISOString(),
    readOnly: true,
    triggers,
    afterKickoff: afterKickoff[0]?.n,
    versions,
    unmappedVersions: unmapped,
    outcomes: outcomes[0],
    migrations,
    runLog: runLog[0],
    lifecycle: {
      events: a.events.length,
      serving,
      models: r.models.map((m) => ({ model: m.model, version: m.version, state: m.state })),
    },
    shadowRerun: {
      differences: shadowRerun,
      identical: shadowRerun.length === 0,
      sameRowCounts: a.forecasts.length === b.forecasts.length,
    },
    shadow: {
      candidates: e1.candidates.map((c) => ({
        model: c.model,
        interim: c.criteria.interim,
        recommend: c.criteria.recommend,
        decisions: c.decisions.map((d) => ({
          decision: d.decision,
          version: d.candidate.version,
          scored: d.evidence.n,
          coverage: d.evidence.coverage,
          vsProduction: d.evidence.vsProduction,
          vsMarket: d.evidence.vsMarket,
        })),
      })),
      demotion: e1.demotion,
      alerts: e1.alerts,
    },
  };
  writeFileSync(join(out, "prod-audit.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `triggers ${String(triggers.length)}; at/after kickoff ${String(report.afterKickoff)}; versions ${String(versions.length)} (${String(unmapped.length)} unmapped); outcomes ${JSON.stringify(report.outcomes)}; shadow rerun identical ${String(report.shadowRerun.identical)}; written ${out}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e, { stack: true }));
    process.exit(1);
  });
