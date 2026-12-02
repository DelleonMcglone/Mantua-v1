/**
 * Task 021 — `generate_thesis` from the structured input: the ten
 * sections as rows, the prose with its sentence-to-field mapping, the
 * monitoring list, Task 020's call and rules version, and the source ids.
 *
 * A thesis is written for Actionable, Wait and Investigate calls; a Pass
 * has none. The prose comes from the versioned template (no language
 * model). If "Why Mantua differs" would be longer than "The market's
 * case", fewer factors are named in both until it is not. A thesis that
 * still fails a check is returned as refused, never shipped.
 */

import { execution, catalysts, plan, risks } from "./build-plan.ts";
import { marketCase } from "./build-market.ts";
import { monitoring } from "./build-monitoring.ts";
import { evidence } from "./build-evidence.ts";
import { externalEvidence } from "./build-external.ts";
import { headline, view, whyDiffers } from "./build-view.ts";
import { check } from "./checks.ts";
import { THESIS_NOTE, type Thesis, type ThesisInput } from "./types.ts";
import { writer } from "./writer.ts";

export const MAX_FACTORS = 2;
export type Generated =
  | { ok: true; thesis: Thesis }
  | { ok: false; reason: string; thesis: Thesis | null };

function build(i: ThesisInput, maxFactors: number): Thesis | null {
  const a = i.assessment;
  if (a.call === "Pass") return null;
  const w = writer(i);
  headline(w);
  view(w);
  whyDiffers(w, i, maxFactors);
  evidence(w, i);
  marketCase(w, i, maxFactors);
  execution(w, i);
  risks(w, i);
  catalysts(w, i);
  plan(w, i);
  const watch = monitoring(w, i);
  const prose = w.sentences.map((s) => s.text).join(" ");
  return {
    schema: "thesis/1",
    writer: "template/1",
    contractId: a.contractId,
    side: a.side,
    gameId: a.gameId,
    asOf: a.asOf,
    kickoffMs: a.kickoffMs,
    call: a.call,
    rulesVersion: a.rulesVersion,
    sections: w.sections,
    sentences: w.sentences,
    prose,
    monitoring: watch,
    words: prose.split(/\s+/).filter(Boolean).length,
    checks: check(w.sentences, i),
    externalEvidence: externalEvidence(i.findings ?? []),
    sources: { ...a.sources, thesisWriter: "template/1" },
    note: THESIS_NOTE,
  };
}

/**
 * @param i Task 020's assessment and facts, and the detail of their sources
 * @returns the thesis; refused with the reason when the call is Pass or a check fails
 */
export function generateThesis(i: ThesisInput): Generated {
  if (i.assessment.call === "Pass")
    return { ok: false, reason: "a Pass has no thesis", thesis: null };
  let thesis: Thesis | null = null;
  for (let k = MAX_FACTORS; k >= 1; k -= 1) {
    thesis = build(i, k);
    if (thesis?.checks.balance.ok) break;
  }
  if (!thesis) return { ok: false, reason: "a Pass has no thesis", thesis: null };
  const c = thesis.checks;
  const external = thesis.externalEvidence.problems;
  if (c.ok && external.length === 0) return { ok: true, thesis };
  const reason = [
    ...c.unfaithful,
    ...external.map((p) => `external evidence: ${p}`),
    ...(c.balance.ok ? [] : ["the market's case is missing or shorter than Mantua's"]),
    ...c.banned.map((b) => `banned language: ${b}`),
  ].join("; ");
  return { ok: false, reason, thesis };
}
