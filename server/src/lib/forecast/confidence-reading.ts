/**
 * Task 108 — the one-sentence reading of the confidence measure, generated
 * from the report's own numbers so it can never say more than they do.
 */

import type { ConfidenceReport } from "./confidence.ts";

export function confidenceReading(r: Omit<ConfidenceReport, "reading">): string {
  if (r.n === 0) return "No settled pregame views to measure.";
  const parts: string[] = [];
  if (r.extremity.diff !== null)
    parts.push(
      `on ${String(r.nWithReference)} views with a book line the model sits ${(Math.abs(r.extremity.diff) * 100).toFixed(1)} points ${r.extremity.diff < 0 ? "nearer" : "further from"} 50% than the book on average` +
        (r.extremity.shareModelNearer50 === null
          ? ""
          : ` (nearer on ${(r.extremity.shareModelNearer50 * 100).toFixed(0)}% of them)`),
    );
  if (r.marketSlope.slope !== null)
    parts.push(`its log-odds move ${r.marketSlope.slope.toFixed(2)}× the market's`);
  if (r.outcomeSlope.model)
    parts.push(
      `the outcome slope is ${r.outcomeSlope.model.slope.toFixed(2)} (1 = calibrated, above 1 = underconfident)` +
        (r.outcomeSlope.model.ci95
          ? ` with a 95% interval of [${r.outcomeSlope.model.ci95[0].toFixed(2)}, ${r.outcomeSlope.model.ci95[1].toFixed(2)}]`
          : ""),
    );
  return `${parts.join("; ")}. ${r.temperature.note}.`;
}
