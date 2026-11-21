/**
 * Task 011 — writes the Stage 1 evidence report (docs/stage-1-gate-report.md)
 * and the Stage 2 signal eligibility list
 * (docs/benchmarks/gate-011-2026-11-21/eligibility.json) from the committed
 * runs. Refuses to write when any number in the report lacks a source run.
 *
 *   npm run gate:report -w @mantua/server
 */

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { evidenceFor } from "../lib/gate/eligibility-evidence.ts";
import { eligibility } from "../lib/gate/eligibility.ts";
import { renderReport } from "../lib/gate/report.ts";
import { unsourced } from "../lib/gate/sourced.ts";
import { DOCS, GATE, loadInputs } from "./gate-report-inputs.ts";
import { sections } from "./gate-report-parts.ts";
import { INTRO } from "./gate-report-text.ts";

const x = loadInputs();
const vaultModels = new Set(x.vault.lines.map((l) => l.model));
const list = eligibility(
  evidenceFor({
    vault: { ...x.vault, frozen: x.vault.config.frozen },
    exclusions: x.exclusions,
    prospective: x.prospective,
    synthesis: {
      runId: x.synthesis.runId,
      path: x.synthesis.path,
      versions: x.synthesis.modes.map((m) => ({ decision: m.decision, id: m.productionId })),
    },
    shadow: x.prod.lifecycle.models
      .filter((m) => m.state === "shadow" && m.model !== "synthesis" && !vaultModels.has(m.model))
      .map((m) => ({
        signal: m.model,
        version: m.version,
        evidence: `${x.prod.path} lifecycle.models`,
      })),
  }),
);
const eligibilityPath = `${GATE}/eligibility.json`;
const md = renderReport({
  title: "Stage 1 evidence report — when forecasts beat market prices, and when they don't",
  intro: INTRO,
  sections: sections(x, list.approvedModels, list.signals.length, eligibilityPath),
});

const bad = unsourced(md);
if (bad.length) {
  console.error(`refused: ${String(bad.length)} lines without a source run:\n${bad.join("\n")}`);
  process.exit(1);
}
const { runId: _r, path: diffsPath, ...summary } = x.audits.reproduction;
writeFileSync(
  resolve(DOCS, diffsPath),
  `${JSON.stringify({ original: "vault-007-2026-11-19", reproduction: "vault-007-reproduction-2026-11-21", tolerance: 1e-12, ...summary, diffs: x.reproDiffs }, null, 2)}\n`,
);
writeFileSync(resolve(DOCS, eligibilityPath), `${JSON.stringify(list, null, 2)}\n`);
writeFileSync(resolve(DOCS, "stage-1-gate-report.md"), md);
console.log(
  `written: docs/stage-1-gate-report.md; ${eligibilityPath} (${String(list.approvedModels)} model signals approved)`,
);
