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
import { calibrationSection } from "../lib/gate/report-calibration.ts";
import { disagreementSection } from "../lib/gate/report-disagreement.ts";
import { beatsSection, cantTellSection, marketSection } from "../lib/gate/report-evidence.ts";
import { integritySection } from "../lib/gate/report-integrity.ts";
import { statusSection } from "../lib/gate/report-status.ts";
import { headline, limitations, renderReport } from "../lib/gate/report.ts";
import { unsourced } from "../lib/gate/sourced.ts";
import { DOCS, GATE, loadInputs } from "./gate-report-inputs.ts";
import { gateDecisionSection, INTRO } from "./gate-report-text.ts";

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
const target = (label: string, key: "outcome" | "marketMoreReliable" | "clv") => ({
  label,
  n: Number(/of (\d+)\)/.exec(x.prospective.lines[0].status[key])?.[1] ?? NaN),
});

const md = renderReport({
  title: "Stage 1 evidence report — when forecasts beat market prices, and when they don't",
  intro: INTRO,
  sections: [
    headline({
      vault: x.vault,
      cells: x.explain.cells,
      explain: x.explain,
      exclusions: x.exclusions,
      eligibility: {
        runId: "gate-011 eligibility list",
        path: eligibilityPath,
        approvedModels: list.approvedModels,
        signals: list.signals.length,
      },
      prospective: {
        runId: x.prospective.runId,
        path: x.prospective.path,
        lines: x.prospective.lines.length,
        powered: x.prospective.lines.filter((l) => !l.status.outcome.startsWith("interim")).length,
        maxScored: Math.max(...x.prospective.lines.map((l) => l.scored)),
      },
    }),
    beatsSection(x.vault, x.explain.cells, x.explain),
    marketSection(x.vault, x.exclusions, x.audits.reproduction.notReproduced),
    cantTellSection(x.vault, {
      runId: x.prospective.runId,
      path: x.prospective.path,
      needed: [
        target("Outcome tests (model − decision-time market, log loss)", "outcome"),
        target(
          "Market-more-reliable test (Task 010 criteria, per decision time)",
          "marketMoreReliable",
        ),
        target("Closing line value", "clv"),
      ],
    }),
    calibrationSection(x.vault, x.dev, x.favourites, x.exclusions),
    disagreementSection(x.explain.cells, x.explain, x.exclusions),
    statusSection(x.prod, x.prospective),
    integritySection(x.audits, x.exclusions),
    limitations({
      power: x.power,
      reproduction: x.audits.reproduction,
      prod: x.prod,
      cadence: { runId: "gate-011 live-recorder cadence", path: `${GATE}/live-cadence.json` },
      explain: x.explain,
      cells: x.explain.cells.length,
    }),
    gateDecisionSection(eligibilityPath),
  ],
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
