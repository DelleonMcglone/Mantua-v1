/**
 * Task 009 — the hand-check samples: up to four cases per first label from
 * 2025, QB-change games first, one case per game, each with the evidence a
 * reviewer needs (labels, dominant source, factor differences, residual,
 * QB values at both decision times, injury and rest flags, unconfirmed
 * inputs, the market's move); and the re-check of an earlier sample's
 * exact cases under the current rules.
 */

import type { FeatureRow } from "../lib/adjust/features.ts";
import type { GameCase } from "./explain-sets.ts";

export interface HandCase {
  set: string;
  decision: string;
  gameId: string;
  model: string;
  y: 0 | 1 | null;
  market: number;
  p: number;
  gap: number;
  labels: { category: string; evidence: Record<string, number | string> }[];
  dominant: { source: string; share: number } | null;
  factorDiffs: Record<string, number>;
  residual: { name: string; value: number }[];
  facts: Record<string, unknown>;
}

type Rows = { report: ReadonlyMap<string, FeatureRow>; inactives: ReadonlyMap<string, FeatureRow> };

/** One reviewable case with every fact the reviewer needs. */
function handCase(c: GameCase, m: GameCase["models"][number], rows: Rows): HandCase {
  const rep = rows.report.get(c.gameId);
  const ina = rows.inactives.get(c.gameId);
  return {
    set: c.set,
    decision: c.decision,
    gameId: c.gameId,
    model: m.model,
    y: c.y,
    market: c.market,
    p: m.p,
    gap: m.gap.gap,
    labels: m.classification.labels,
    dominant: m.classification.dominant,
    factorDiffs: Object.fromEntries(
      Object.entries(m.gap.byFactor)
        .filter(([, v]) => v.diff !== 0)
        .map(([k, v]) => [k, v.diff]),
    ),
    residual: m.gap.residual.parts,
    facts: {
      qbChangeAtKickoff: ina?.seg.qbChange ?? null,
      qbAdjAtReport: rep?.x.qbAdj ?? null,
      qbAdjAtInactives: ina?.x.qbAdj ?? null,
      heavyInjury: ina?.seg.heavyInjury ?? null,
      shortRest: ina?.seg.shortRest ?? null,
      neutral: ina?.seg.neutral ?? null,
      stage: ina?.seg.stage ?? null,
      unconfirmed: m.unconfirmed,
      marketMove: m.move,
    },
  };
}

/**
 * Up to `perCategory` cases per first label, QB-change games first, one
 * case per game, skipping the games in `exclude`.
 */
export function handSample(
  cases: readonly GameCase[],
  rows: Rows,
  perCategory: number,
  exclude: ReadonlySet<string> = new Set(),
): HandCase[] {
  const pool = cases.flatMap((c) =>
    exclude.has(c.gameId)
      ? []
      : c.models
          .filter((m) => m.classification.material)
          .map((m) => ({ c, m, qb: rows.inactives.get(c.gameId)?.seg.qbChange ?? false })),
  );
  pool.sort(
    (a, b) =>
      Number(b.qb) - Number(a.qb) ||
      a.c.gameId.localeCompare(b.c.gameId) ||
      a.m.model.localeCompare(b.m.model),
  );
  const taken = new Map<string, number>();
  const seen = new Set<string>();
  const out: HandCase[] = [];
  for (const { c, m } of pool) {
    const cat = m.classification.labels[0]?.category ?? "";
    if ((taken.get(cat) ?? 0) >= perCategory || seen.has(c.gameId)) continue;
    taken.set(cat, (taken.get(cat) ?? 0) + 1);
    seen.add(c.gameId);
    out.push(handCase(c, m, rows));
  }
  return out;
}

/**
 * The same cases as an earlier sample, under the current rules. A set holds
 * both decision times, so a case is matched on its set, game and model and
 * on the market it recorded (that decision time's market).
 */
export function recheck(
  cases: readonly GameCase[],
  rows: Rows,
  prev: readonly { set: string; gameId: string; model: string; market: number }[],
): HandCase[] {
  return prev.flatMap((p) => {
    const c = cases.find(
      (x) => x.set === p.set && x.gameId === p.gameId && Math.abs(x.market - p.market) < 1e-12,
    );
    const m = c?.models.find((x) => x.model === p.model);
    return c && m ? [handCase(c, m, rows)] : [];
  });
}
