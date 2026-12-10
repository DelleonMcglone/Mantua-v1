/**
 * Task 119 — `mantua_forecast_calibration` as a reliability chart: how
 * often what Mantua called 60–70% happened, band by band, with the matched
 * Brier pair. The result's own flags are kept: a band short of the
 * minimum stays marked, an empty band has no point, and the two Brier
 * scores are drawn only as the tool gives them, on the same games, with
 * the tool's own reading of their difference against chance. No
 * shadow model is in this result, and none is drawn.
 */
import { arr, bps, count, fraction, iso, ok, rec, str } from "./guards.ts";
import type { Adapter } from "./visualization-types.ts";
import { BRIER_LABELS } from "./visualization-types-p1.ts";
import type { BrierLabel, Calibration, CalibrationBin } from "./visualization-types-p1.ts";

/** `mantua_forecast_calibration` → predicted against observed. */
export const calibrationAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const sample = rec(data["sample"]);
  const scored = count(sample?.["games"]);
  const minPerBand = count(sample?.["minPerBand"]);
  const minToCompare = count(sample?.["minToCompare"]);
  if (!scored || minPerBand === null || minToCompare === null) return [];
  const bins = arr(data["bins"]).flatMap((raw): CalibrationBin[] => {
    const b = rec(raw);
    const fromBps = bps(b?.["fromBps"]);
    const toBps = bps(b?.["toBps"]);
    const n = count(b?.["count"]);
    if (!b || fromBps === null || toBps === null || toBps <= fromBps || n === null) return [];
    const mean = bps(b["meanPredictedBps"]);
    const hit = bps(b["hitRateBps"]);
    // A band with forecasts must say where they sit; one that does not is left out.
    if (n > 0 && (mean === null || hit === null)) return [];
    return [
      {
        fromBps,
        toBps,
        count: n,
        meanPredictedBps: n > 0 ? mean : null,
        hitRateBps: n > 0 ? hit : null,
        // Never more generous than the count itself.
        enough: b["enough"] === true && n >= minPerBand,
      },
    ];
  });
  if (!bins.some((b) => b.count > 0)) return [];
  const s = rec(data["scores"]);
  const n = count(s?.["n"]);
  const mantua = fraction(s?.["mantuaBrier"]);
  const reference = fraction(s?.["referenceBrier"]);
  const period = rec(data["period"]);
  const from = iso(period?.["from"]);
  const to = iso(period?.["to"]);
  const modelVersion = str(data["modelVersion"]);
  const out: Calibration = {
    kind: "calibration",
    id: `calibration:${modelVersion ?? "all"}:${String(scored)}`,
    title: "Mantua's forecasts: predicted against what happened",
    modelVersion,
    period: from && to ? { from, to } : null,
    games: scored,
    minPerBand,
    minToCompare,
    bins,
    scores:
      n && mantua !== null && reference !== null
        ? { n, mantuaBrier: mantua, referenceBrier: reference, label: labelOf(s?.["label"]) }
        : null,
    versions: arr(data["modelVersions"]).flatMap((raw) => {
      const v = rec(raw);
      const version = str(v?.["version"]);
      const c = count(v?.["games"]);
      return version && c !== null ? [{ version, games: c }] : [];
    }),
    source:
      "Mantua's forecast ledger: each game's last forecast before kickoff, scored after the game",
    asOf: iso(data["generatedAt"]),
    notes: [
      "The estimator's record, home team's side. Not a prediction. Models scored elsewhere (shadow models, a model served from the live store) are not included.",
    ],
  };
  return [out];
};

const labelOf = (v: unknown): BrierLabel | null => BRIER_LABELS.find((l) => l === v) ?? null;

/**
 * What the matched Brier pair may say in words: nothing below the minimum
 * sample, whatever the tool's label; above it, the tool's own reading
 * against chance, and a direction only when the tool named one.
 */
export function brierVerdict(c: Pick<Calibration, "scores" | "minToCompare">): string | null {
  if (c.scores === null) return null;
  const { n, label } = c.scores;
  if (n < c.minToCompare || label === "too few to judge") {
    return `Too few to compare: ${String(n)} games, and ${String(c.minToCompare)} are needed before either score is called lower.`;
  }
  if (label === null) return null;
  if (label === "within the noise") {
    return `Over ${String(n)} games the difference between the two scores is within what chance alone produces: neither is shown to be lower.`;
  }
  const who = label === "agent better" ? "Mantua's" : "The reference price's";
  return `${who} score is lower over these ${String(n)} games, by more than chance alone explains. It is a record, and says nothing about the next game.`;
}
