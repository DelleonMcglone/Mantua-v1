/**
 * Task 009 — the plain-language summary, written only from the structured
 * explanation through the shared templates (templates.ts): the market, the
 * synthesis and its evidence flag, up to three of the largest material
 * disagreements with their labels, dominant source and track record, and
 * the pre-registered advice as the last sentence. It never recommends a
 * trade. Pure.
 */

import type { Explanation } from "./explain.ts";
import { ADVICE_SENTENCE, fmt } from "./templates.ts";

export const MAX_MODELS = 3;

export function summarize(e: Omit<Explanation, "summary">): string {
  const c = e.comparison;
  const out: string[] = [];
  out.push(
    c.market === null
      ? "No market at as_of, so the models are compared with each other only."
      : `Market: ${fmt.pct(c.market)} home win at ${e.decision}.`,
  );
  const syn = c.rows.find((r) => r.kind === "synthesis");
  out.push(
    `Synthesis: ${syn?.p != null ? fmt.pct(syn.p) : "none"} (version ${c.synthesisVersion}); the evidence flag is ${c.evidence ? "on" : "off"}.`,
  );
  const material = e.models
    .filter((m) => m.classification.material)
    .sort((a, b) => Math.abs(b.gap.gap) - Math.abs(a.gap.gap))
    .slice(0, MAX_MODELS);
  if (c.market !== null && material.length === 0)
    out.push(`Every model is within ${fmt.lo2(e.thresholds.material)} log-odds of the market.`);
  for (const m of material) {
    const row = c.rows.find((r) => r.name === m.model);
    const labels = m.classification.labels.map((l) => l.category).join(", ");
    out.push(
      `Model ${m.model} is ${fmt.abs1(row?.gapPoints ?? 0)} points ${m.gap.gap > 0 ? "above" : "below"} the market (${labels}).`,
    );
    const dom = m.classification.dominant;
    if (dom)
      out.push(`Largest source: ${dom.source} (${fmt.share(dom.share)} of the gap's parts).`);
    m.classification.labels.forEach((l, k) => {
      const r = m.records[k];
      out.push(
        r?.lossDiff
          ? `Track record for ${r.category} on ${r.dominant}, ${r.decision}: ${r.judgement} (n ${fmt.int(r.n)}, loss difference ${fmt.lo3(r.lossDiff.mean)} [${fmt.lo3(r.lossDiff.lo)}, ${fmt.lo3(r.lossDiff.hi)}]).`
          : `No track record for ${l.category} at ${e.decision}.`,
      );
    });
  }
  out.push(ADVICE_SENTENCE[e.advice]);
  return out.join(" ");
}
