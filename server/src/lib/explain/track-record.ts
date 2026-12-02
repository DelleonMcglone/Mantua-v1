/**
 * Task 009 — the out-of-sample track record of disagreement types. Each
 * row is one (model, game, decision time) material disagreement from the
 * walk-forward forecasts; in-sample and vault rows are refused. Per cell
 * (decision time × category × dominant source, plus "any" source): the
 * model's log loss minus the market's, the closing line value (the
 * market's later move signed toward the model) where measured, each with a
 * seeded bootstrap interval, and a judgement. Pure.
 */

import { bootstrapMeanCi, type MeanCi } from "../calibration/bootstrap.ts";
import { isVaultSeason } from "../vault/seasons.ts";
import type { Category } from "./classify.ts";

export interface RecordRow {
  season: number;
  trainedThrough: number;
  decision: string;
  category: Category;
  dominant: string;
  model: string;
  lossDiff: number;
  clv: number | null;
}

export type Judgement =
  | "too few to judge"
  | "model lost to the market"
  | "model beat the market"
  | "no clear difference"
  | "market likely better informed";

export interface Cell {
  decision: string;
  category: Category;
  dominant: string;
  n: number;
  lossDiff: MeanCi | null;
  clvN: number;
  clv: MeanCi | null;
  judgement: Judgement;
}

export const ANY = "any";

function judge(category: Category, n: number, ld: MeanCi | null, min: number): Judgement {
  if (n < min || !ld) return "too few to judge";
  if (ld.hi < 0) return "model beat the market";
  if (category === "information timing") return "market likely better informed";
  return ld.lo > 0 ? "model lost to the market" : "no clear difference";
}

export function trackRecord(
  rows: readonly RecordRow[],
  o: { seed: number; resamples: number; minGames: number },
): Cell[] {
  for (const r of rows) {
    if (isVaultSeason(r.season)) throw new Error(`track record: vault season ${String(r.season)}`);
    if (r.trainedThrough >= r.season)
      throw new Error(`track record: in-sample row (${r.model} ${String(r.season)})`);
  }
  const groups = new Map<string, RecordRow[]>();
  for (const r of rows)
    for (const dom of [r.dominant, ANY]) {
      const k = JSON.stringify([r.decision, r.category, dom]);
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
  return [...groups].map(([k, rs]) => {
    const [decision, category, dominant] = JSON.parse(k) as [string, Category, string];
    const ld = bootstrapMeanCi(
      rs.map((r) => r.lossDiff),
      o,
    );
    const clvs = rs.flatMap((r) => (r.clv === null ? [] : [r.clv]));
    return {
      decision,
      category,
      dominant,
      n: rs.length,
      lossDiff: ld,
      clvN: clvs.length,
      clv: bootstrapMeanCi(clvs, o),
      judgement: judge(category, rs.length, ld, o.minGames),
    };
  });
}

export const recordFor = (
  cells: readonly Cell[],
  decision: string,
  category: Category,
  dominant: string,
): Cell | undefined =>
  cells.find((c) => c.decision === decision && c.category === category && c.dominant === dominant);
