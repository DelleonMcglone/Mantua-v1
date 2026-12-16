/**
 * Track C1 — closing-line value broken down by league, horizon, forecast
 * probability range and model version, each cell with an interval that
 * resamples whole weeks (games in one week share news and market moods,
 * so they are not independent draws: Track B4) and the count of records
 * left out for a missing quote.
 *
 * CLV itself is `clv.ts`: the side the model favours against the market at
 * forecast time, closing minus forecast-time probability, in bps. Positive
 * CLV is supporting evidence, never proof of profit. Pure.
 */

import { clusterBootstrapMeanCi } from "../calibration/cluster-bootstrap.ts";
import { clvItems, type ClvItem } from "./clv.ts";
import type { ScoredRecord } from "./scoring.ts";
import { horizonBucket } from "./slices.ts";

export const CLV_SLICE_SEED = 20261216;
export const PROBABILITY_BANDS = [
  [0, 2500],
  [2500, 4000],
  [4000, 6000],
  [6000, 7500],
  [7500, 10_001],
] as const;

/** The band of the selected side's forecast-time probability, e.g. "40–60%". */
export function probabilityBand(bps: number): string {
  const b = PROBABILITY_BANDS.find(([lo, hi]) => bps >= lo && bps < hi) ?? PROBABILITY_BANDS[4];
  return `${String(b[0] / 100)}–${String(Math.min(b[1], 10_000) / 100)}%`;
}

/** League and ISO-style week of kickoff (UTC Monday start): the resampling unit. */
export function weekCluster(league: string | null, startsAt: Date): string {
  const d = new Date(
    Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth(), startsAt.getUTCDate()),
  );
  const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
  return `${league ?? "unknown"}|${monday.toISOString().slice(0, 10)}`;
}

export interface ClvCell {
  key: string;
  n: number;
  weeks: number;
  meanClvBps: number | null;
  /** 95% interval resampling whole weeks; null below two weeks. */
  ci: { lo: number; hi: number } | null;
  sharePositive: number | null;
  executable: number;
  missing: { noReference: number; noClosing: number; noSelection: number };
}

export type ClvDimension = "league" | "horizon" | "probability" | "model";

export interface ClvSliceReport {
  all: ClvCell;
  by: Record<ClvDimension, ClvCell[]>;
  /** Cells below this many records are listed but should not be read. */
  minCell: number;
}

interface Tagged {
  record: ScoredRecord;
  item: ClvItem | null;
  missing: keyof ClvCell["missing"] | null;
}

function tag(records: readonly ScoredRecord[]): Tagged[] {
  const out: Tagged[] = [];
  for (const r of records) {
    const before = clvItems([r]);
    const item = before.items.at(0) ?? null;
    const reason = (Object.keys(before.skipped) as (keyof ClvCell["missing"])[]).find(
      (k) => before.skipped[k] > 0,
    );
    if (item || reason) out.push({ record: r, item, missing: reason ?? null });
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function cell(key: string, rows: readonly Tagged[], seed: number, resamples?: number): ClvCell {
  const items = rows.flatMap((t) => (t.item ? [t] : []));
  const xs = items.map((t) => (t.item as ClvItem).clvBps);
  const clusters = items.map((t) => weekCluster(t.record.league, t.record.eventStartsAt));
  const weeks = new Set(clusters).size;
  const ci =
    weeks >= 2
      ? clusterBootstrapMeanCi(
          xs,
          clusters,
          resamples === undefined ? { seed } : { seed, resamples },
        )
      : null;
  const missing = { noReference: 0, noClosing: 0, noSelection: 0 };
  for (const t of rows) if (t.missing) missing[t.missing] += 1;
  return {
    key,
    n: xs.length,
    weeks,
    meanClvBps: xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null,
    ci: ci ? { lo: round1(ci.lo), hi: round1(ci.hi) } : null,
    sharePositive: xs.length ? xs.filter((x) => x > 0).length / xs.length : null,
    executable: items.filter((t) => (t.item as ClvItem).executable).length,
    missing,
  };
}

const KEYS: Record<ClvDimension, (t: Tagged) => string> = {
  league: (t) => t.record.league ?? "unknown",
  horizon: (t) => horizonBucket(t.record),
  // a record with no selection has no selected side; band the model's own probability
  probability: (t) => probabilityBand(t.item?.forecastTimeBps ?? t.record.agentBps),
  model: (t) => t.record.modelVersion,
};

/**
 * @param records scored pregame records (as `clvReport` takes)
 * @param o the resampling seed and the smallest cell worth reading
 */
export function clvSliceReport(
  records: readonly ScoredRecord[],
  o: { seed?: number; minCell?: number; resamples?: number } = {},
): ClvSliceReport {
  const seed = o.seed ?? CLV_SLICE_SEED;
  const tagged = tag(records);
  const by = Object.fromEntries(
    (Object.keys(KEYS) as ClvDimension[]).map((dim) => {
      const groups = new Map<string, Tagged[]>();
      for (const t of tagged) {
        const k = KEYS[dim](t);
        groups.set(k, [...(groups.get(k) ?? []), t]);
      }
      return [
        dim,
        [...groups.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, rows]) => cell(k, rows, seed, o.resamples)),
      ];
    }),
  ) as Record<ClvDimension, ClvCell[]>;
  return { all: cell("all", tagged, seed, o.resamples), by, minCell: o.minCell ?? 30 };
}
