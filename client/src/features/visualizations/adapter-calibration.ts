/**
 * Task 119 — `mantua_forecast_calibration` as a reliability chart:
 * predicted probability against observed frequency, by band, with the
 * games behind each band and both Brier scores on the same games.
 *
 * The result must add up before anything is drawn: the bands' games sum
 * to the sample, each band sits on the ten-point grid once, and
 * `sufficient` agrees with the counts. Below the minimum the counts are
 * kept and the bands and the verdict are not, so the card can say what
 * is missing without drawing a conclusion. A Brier pair is kept only when
 * both scores are on the whole sample and the label is one this client
 * knows; the verdict is the result's label, never worked out here.
 */
import { arr, bps, count, iso, num, ok, rec, str } from "./guards.ts";
import type { Adapter } from "./visualization-types.ts";
import type {
  Calibration,
  CalibrationBand,
  CalibrationVerdict,
} from "./visualization-types-models.ts";

const VERDICT: Readonly<Record<string, CalibrationVerdict>> = {
  "agent better": "better",
  "agent worse": "worse",
  "within the noise": "noise",
  "too few to judge": "too_few",
};

const BAND_WIDTH = 1000;

function band(v: unknown): CalibrationBand | null {
  const b = rec(v);
  const fromBps = bps(b?.["fromBps"]);
  const games = count(b?.["games"]);
  const meanPredictedBps = bps(b?.["meanPredictedBps"]);
  const observedBps = bps(b?.["observedBps"]);
  if (!b || fromBps === null || games === null || meanPredictedBps === null || observedBps === null)
    return null;
  if (fromBps % BAND_WIDTH !== 0 || fromBps >= 10_000 || games === 0) return null;
  // The mean of a band's forecasts lies inside the band.
  if (meanPredictedBps < fromBps || meanPredictedBps > fromBps + BAND_WIDTH) return null;
  return {
    fromBps,
    toBps: fromBps + BAND_WIDTH,
    games,
    meanPredictedBps,
    observedBps,
    thin: b["thin"] === true,
  };
}

/** The bands, ordered, or null when they do not add up to the sample. */
function bandsOf(raw: unknown, games: number): CalibrationBand[] | null {
  const bands = arr(raw).flatMap((b) => band(b) ?? []);
  const distinct = new Set(bands.map((b) => b.fromBps)).size === bands.length;
  const total = bands.reduce((s, b) => s + b.games, 0);
  if (!distinct || total !== games) return null;
  return bands.sort((a, b) => a.fromBps - b.fromBps);
}

function brierOf(raw: unknown, games: number): Calibration["brier"] {
  const b = rec(raw);
  const model = num(b?.["model"]);
  const baseline = num(b?.["baseline"]);
  const verdict = VERDICT[str(b?.["label"]) ?? ""] as CalibrationVerdict | undefined;
  const inRange = (x: number | null): x is number => x !== null && x >= 0 && x <= 1;
  if (!inRange(model) || !inRange(baseline) || !verdict || count(b?.["games"]) !== games)
    return null;
  return { model, baseline, verdict };
}

/** `mantua_forecast_calibration` → the forecast record's reliability chart. */
export const calibrationAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const games = count(data["games"]);
  const minimumGames = count(data["minimumGames"]);
  const stated = data["sufficient"];
  if (games === null || minimumGames === null || minimumGames === 0) return [];
  if (typeof stated !== "boolean" || stated !== games >= minimumGames) return [];
  const bands = stated ? bandsOf(data["bins"], games) : [];
  if (bands === null) return [];
  const scope = rec(data["scope"]);
  const league = str(scope?.["league"]);
  const period = rec(data["period"]);
  const from = iso(period?.["from"]);
  const to = iso(period?.["to"]);
  const error = num(data["calibrationErrorBps"]);
  const leftOut = rec(data["leftOut"]);
  const out: Calibration = {
    kind: "calibration",
    id: `calibration:${league ?? "all"}:${String(games)}:${to ?? "none"}`,
    title: `Mantua's forecast record${league ? ` (${league.toUpperCase()})` : ""}: predicted against observed`,
    games,
    minimumGames,
    sufficient: stated,
    period: from !== null && to !== null ? { from, to } : null,
    league,
    versions: arr(data["versions"]).flatMap((v) => {
      const name = str(rec(v)?.["version"]);
      const n = count(rec(v)?.["games"]);
      return name !== null && n !== null ? [{ version: name, games: n }] : [];
    }),
    bands,
    calibrationErrorPoints:
      stated && error !== null && error >= 0 && error <= 10_000
        ? Math.round(error / 10) / 10
        : null,
    brier: stated ? brierOf(data["brier"], games) : null,
    leftOut: {
      noReference: count(leftOut?.["noReference"]) ?? 0,
      pending: count(leftOut?.["pending"]) ?? 0,
    },
    source: "Mantua forecast ledger, the record behind the public calibration feed",
    asOf: iso(data["generatedAt"]),
    notes: [
      "One forecast per game: the latest made before kickoff, for the home team. Only settled games that had a reference price when the forecast was made.",
      "A record of past forecasts by Mantua's own estimator, not a prediction. The Mantua score model and shadow models are scored separately and are not in this record.",
    ],
  };
  return [out];
};
