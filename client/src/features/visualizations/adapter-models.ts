/**
 * Task 119 — `mantua_analyze_market` as a model comparison: the analysed
 * team's probability from the sportsbook consensus (the baseline), from
 * the model the analysis serves, and from the display-only blend when the
 * result carries one, with each row's gap to the baseline in points.
 *
 * A model row exists only while the slot serves a model: a
 * consensus-served analysis has no independent number, so nothing is
 * drawn. A shadow model is named only to say its forecasts are not shown;
 * its number is never read. Pregame only, like the probability bar.
 */
import { bps, flip, iso, ok, rec, str } from "./guards.ts";
import type { Adapter } from "./visualization-types.ts";
import type { ModelComparison, ModelRole, ModelRow } from "./visualization-types-models.ts";

const ROLE_LABEL: Record<Exclude<ModelRole, "baseline" | "blend">, string> = {
  production: "Mantua production model",
  score: "Mantua score model",
  model: "Mantua model",
};

/** A gap in percentage points, one decimal. */
const points = (value: number, baseline: number): number =>
  Math.round((value - baseline) / 10) / 10;

/** `mantua_analyze_market` → the analysed team's probability by model. */
export const modelComparisonAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const outcome = str(data["team"]);
  if (!outcome || rec(data["brief"])?.["status"] !== "pregame") return [];
  const away = data["side"] === "away";
  const forSide = (homeBps: unknown): number | null => {
    const b = bps(homeBps);
    return b === null ? null : away ? flip(b) : b;
  };
  const probabilities = rec(data["probabilities"]);
  const production = rec(data["production"]);
  const baseline =
    forSide(probabilities?.["marketHomeBps"]) ??
    bps(rec(data["bookLine"])?.["impliedProbabilityBps"]);
  const model =
    production?.["source"] === "model" ? bps(rec(data["analysis"])?.["probabilityBps"]) : null;
  if (baseline === null || model === null) return [];
  const stated = production?.["role"];
  const role: ModelRole = stated === "production" || stated === "score" ? stated : "model";
  const name = str(production?.["model"]);
  const rows: ModelRow[] = [
    {
      role: "baseline",
      label: "Sportsbook consensus, vig removed",
      version: null,
      bps: baseline,
      gapPoints: null,
    },
    {
      role,
      label: name ? `${ROLE_LABEL[role]} (${name})` : ROLE_LABEL[role],
      version: str(production?.["version"]),
      bps: model,
      gapPoints: points(model, baseline),
    },
  ];
  const blend = forSide(probabilities?.["calibratedHomeBps"]);
  if (blend !== null) {
    rows.push({
      role: "blend",
      label: "Blend of the model and the line: display only, never traded",
      version: str(probabilities?.["calibrationVersion"]),
      bps: blend,
      gapPoints: points(blend, baseline),
    });
  }
  const id = str(rec(data["game"])?.["providerEventId"]) ?? outcome;
  const out: ModelComparison = {
    kind: "model_comparison",
    id: `model_comparison:${id}:${outcome}`,
    title: `Models compared: ${outcome} to win`,
    outcome,
    rows,
    withheld:
      probabilities?.["teamStrengthState"] === "shadow"
        ? [
            "A team-strength model runs in shadow mode: its forecasts are recorded for evaluation and are not shown here.",
          ]
        : [],
    source: "Mantua analysis",
    asOf: iso(rec(data["snapshot"])?.["asOf"]),
    notes: [
      "Each row is its own number: no ensemble of them is served.",
      "This analysis states no uncertainty range for these numbers. A gap to the line is a difference between a model and a price, not an edge.",
    ],
  };
  return [out];
};
