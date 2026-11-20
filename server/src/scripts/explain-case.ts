/**
 * Task 009 — the full structured explanation of one historical case: the
 * comparison (every model's probability, gap, 008 weight and 007 verdict,
 * and the synthesis from the production version on the case's market),
 * then the explanation with its classification, track record, advice and
 * summary.
 */

import { compareFrom } from "../lib/explain/compare.ts";
import { explain, type Explanation } from "../lib/explain/explain.ts";
import { inputsOf } from "../lib/explain/terms/inputs.ts";
import type { Cell } from "../lib/explain/track-record.ts";
import type { VerdictLine } from "../lib/synthesis/gate.ts";
import { synthesizeFrom } from "../lib/synthesis/synthesize.ts";
import type { SynthesisVersion } from "../lib/synthesis/types.ts";
import type { GameCase } from "./explain-sets.ts";

export interface CaseContext {
  verdicts: readonly VerdictLine[];
  /** The decision label the models' 007 verdicts are read at. */
  verdictDecision: string;
  synthesis: SynthesisVersion;
  cells: readonly Cell[];
  version: string;
}

export function explanationFor(c: GameCase, x: CaseContext): Explanation {
  const syn = synthesizeFrom(x.synthesis, c.gameId, c.asOf, { p: c.market, asOf: c.asOf }, {});
  const comparison = compareFrom({
    gameId: c.gameId,
    asOf: c.asOf,
    decision: c.decision,
    market: { p: c.market, asOf: c.asOf },
    models: c.models.map((m) => ({
      model: m.model,
      p: m.p,
      asOf: c.modelAsOf,
      verdict:
        x.verdicts.find((l) => l.model === m.model && l.mode === x.verdictDecision)?.adjusted
          .verdict ?? "no 007 verdict",
      weight: x.synthesis.weights.w[m.model] ?? 0,
      eligible: x.synthesis.gate.eligible.includes(m.model),
    })),
    synthesis: { p: syn.p, version: syn.version, evidence: syn.evidence, interval: syn.interval },
  });
  return explain({
    comparison,
    models: c.models.map((m) => ({
      gap: m.gap,
      inputs: inputsOf(m.model),
      move: m.move,
      unconfirmed: m.unconfirmed,
    })),
    cells: x.cells,
    version: { explanation: x.version, synthesis: x.synthesis.id },
  });
}
