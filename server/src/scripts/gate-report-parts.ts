/**
 * Task 011 — assembles the Stage 1 report's sections from the loaded run
 * files: the headline, the evidence and context sections, the limitations
 * and the prepared gate decision. Each section is a pure renderer in
 * lib/gate; this only wires the inputs to them.
 */

import { calibrationSection } from "../lib/gate/report-calibration.ts";
import { cantTellSection } from "../lib/gate/report-cant-tell.ts";
import { devTestCount } from "../lib/gate/report-dev.ts";
import { disagreementSection } from "../lib/gate/report-disagreement.ts";
import { beatsSection, marketSection } from "../lib/gate/report-evidence.ts";
import { extraSection } from "../lib/gate/report-extra.ts";
import { est, link } from "../lib/gate/report-format.ts";
import { integritySection } from "../lib/gate/report-integrity.ts";
import { distinctResults } from "../lib/gate/report-rows.ts";
import { statusSection } from "../lib/gate/report-status.ts";
import { headline, limitations } from "../lib/gate/report.ts";
import { GATE, type Inputs } from "./gate-report-inputs.ts";
import { gateDecisionSection } from "./gate-report-text.ts";

/** Evaluation plan §8, "About". */
const ABOUT = {
  outcome: "5 seasons",
  marketMoreReliable: "3 seasons",
  clv: "rest of 2026 plus 2027 at − 24 h; sooner at − 1 h",
};

/** Interim shadow records whose interval excludes zero, said plainly as interim. */
function shadowNotes(x: Inputs): string[] {
  return x.prod.shadow.candidates.flatMap((c, i) =>
    c.decisions.flatMap((d) => {
      const p = d.vsProduction;
      // under 30 games (the Task 009 floor) an interval says nothing
      if (!p || p.n < 30 || (p.lo <= 0 && p.hi >= 0)) return [];
      return [
        `- **Interim shadow record.** ${c.model} at ${d.decision}: log loss vs production ${est(p.mean, p.lo, p.hi, 3)} over ${String(p.n)} games, below 849 games and a full season, so interim and not evidence (${link(x.prod, `shadow.candidates[${String(i)}]`)}).`,
      ];
    }),
  );
}

export function sections(
  x: Inputs,
  approvedModels: number,
  signals: number,
  eligibilityPath: string,
): string[] {
  const target = (label: string, key: keyof typeof ABOUT) => ({
    label,
    n: Number(/of (\d+)\)/.exec(x.prospective.lines[0].status[key])?.[1] ?? NaN),
    about: ABOUT[key],
  });
  const look = x.audits.extended ?? x.audits.lookahead;
  return [
    headline({
      vault: x.vault,
      cells: x.explain.cells,
      explain: x.explain,
      exclusions: x.exclusions,
      eligibility: {
        runId: "gate-011 eligibility list",
        path: eligibilityPath,
        approvedModels,
        signals,
      },
      prospective: {
        runId: x.prospective.runId,
        path: x.prospective.path,
        lines: x.prospective.lines.length,
        powered: x.prospective.lines.filter((l) => !l.status.outcome.startsWith("interim")).length,
        maxScored: Math.max(...x.prospective.lines.map((l) => l.scored)),
      },
      distinct: distinctResults(x.vault),
      dev: {
        runId: x.devModels.runId,
        path: x.devModels.path,
        leads: x.devModels.modes
          .flatMap((m) => m.results)
          .flatMap((r) => [r.info, r.infoConsensus2025])
          .filter((t) => t?.verdict === "adds information").length,
        tests: devTestCount(x.devModels),
      },
      notes: shadowNotes(x),
    }),
    beatsSection(x.vault, x.explain.cells, x.explain, { run: x.devModels, excl: x.exclusions }),
    marketSection(x.vault, x.exclusions, x.audits.reproduction.notReproduced, x.devModels),
    cantTellSection(x.vault, {
      runId: x.prospective.runId,
      path: x.prospective.path,
      needed: [
        target("Outcome tests (model − decision-time market, log loss)", "outcome"),
        target("Market-more-reliable test (Task 010 criteria)", "marketMoreReliable"),
        target("Closing line value", "clv"),
      ],
    }),
    calibrationSection(x.vault, x.dev, x.favourites, x.exclusions),
    extraSection(x.extra, x.exclusions),
    disagreementSection(x.explain.cells, x.explain, x.exclusions),
    statusSection(x.prod, x.prospective),
    integritySection(x.audits, x.exclusions),
    limitations({
      power: x.power,
      dataVersion: { runId: "gate-011 data-version evidence", path: `${GATE}/data-version.json` },
      lookahead: look,
      reproduction: x.audits.reproduction,
      prod: x.prod,
      cadence: { runId: "gate-011 live-recorder cadence", path: `${GATE}/live-cadence.json` },
      explain: x.explain,
      cells: x.explain.cells.length,
    }),
    gateDecisionSection(eligibilityPath),
  ];
}
