/**
 * Task 010 — the weekly shadow report (docs/runbook-shadow-mode.md).
 *
 *   npm run shadow:report -w @mantua/server -- [out=<dir>] [apply=1] [explain=1 data=<nflverse cache dir>]
 *
 * Reads the lifecycle log, the live store, the ledger, the run log and the
 * market; evaluates every shadow candidate against production and the
 * market under the pre-registered criteria; checks the production model
 * for automatic demotion; writes report.md and run.json. With apply=1 a
 * demotion that fires is appended to the lifecycle log (the slot falls
 * back to market consensus; nothing replaces it without the owner). Exits
 * 2 when any critical alert is open, so the scheduled run fails and the
 * owner is emailed. It never promotes anything.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { db } from "../db/client.ts";
import { replay, servingOf } from "../lib/lifecycle/events.ts";
import { shadowMd } from "../lib/lifecycle/shadow-md.ts";
import { shadowEvaluation, type VaultLine } from "../lib/lifecycle/shadow-run.ts";
import { SLOT } from "../lib/lifecycle/slot-read.ts";
import { appendEvent } from "../lib/lifecycle/store.ts";
import { errorText } from "../lib/error-text.ts";
import { seasonOf } from "./calibration-live-shared.ts";
import { loadShadowData } from "./shadow-data.ts";
import { explainTop } from "./shadow-explain.ts";
import { arg } from "./odds-shared.ts";

const REPO = resolve(import.meta.dirname, "..", "..", "..");
const VAULT = "docs/benchmarks/vault-007-2026-11-19/run.json";

async function main(): Promise<void> {
  const nowMs = Date.now();
  const asOf = new Date(nowMs).toISOString();
  const runId = process.env.GITHUB_RUN_ID ? `gh-${process.env.GITHUB_RUN_ID}` : `local-${asOf}`;
  const data = await loadShadowData(db, SLOT);
  const vault = (JSON.parse(readFileSync(resolve(REPO, VAULT), "utf8")) as { lines: VaultLine[] })
    .lines;
  const e = shadowEvaluation({
    slot: SLOT,
    ...data,
    vault,
    nowMs,
    opts: { seed: 20261120, resamples: 2000 },
  });
  let serving = servingOf(replay(data.events), SLOT);
  const severe = e.demotion.filter((d) => d.demote);
  if (severe.length && typeof serving === "object") {
    const why = severe.map((d) => `${d.decision}: ${d.reasons.join("; ")}`).join(" | ");
    if (arg("apply", "0") === "1") {
      await appendEvent(db, {
        slot: SLOT,
        kind: "demote",
        actor: "automatic (weekly shadow report)",
        reason: why,
        evidence: `shadow-report ${runId}`,
      });
      serving = "market consensus";
      console.log(
        `CRITICAL: production model demoted automatically; the slot serves market consensus. ${why}`,
      );
    } else
      console.log(
        `CRITICAL: the automatic demotion rule fired (not applied: apply=1 not given). ${why}`,
      );
  }
  const explained =
    arg("explain", "0") === "1"
      ? await explainTop(
          resolve(arg("data", "../.nflverse-cache")),
          seasonOf(new Date(nowMs)),
          e,
          data.market,
        )
      : "";
  const out = join(resolve(arg("out", "../shadow-report")), `shadow-${asOf.slice(0, 10)}`);
  mkdirSync(out, { recursive: true });
  const servingText = typeof serving === "object" ? `${serving.model}@${serving.version}` : serving;
  writeFileSync(
    join(out, "report.md"),
    `${shadowMd(e, { asOf, slot: SLOT, serving: servingText, consensus: data.consensusVersion, explained })}\n`,
  );
  writeFileSync(
    join(out, "run.json"),
    `${JSON.stringify({ schema: "shadow-run/1", runId, asOf, serving: servingText, evaluation: e }, null, 2)}\n`,
  );
  const critical = e.alerts.filter((a) => a.severity === "critical");
  console.log(
    `${String(e.candidates.length)} candidates; ${String(e.alerts.length)} alerts (${String(critical.length)} critical); written: ${out}`,
  );
  if (critical.length) process.exit(2);
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    console.error(errorText(err, { stack: true }));
    process.exit(1);
  });
