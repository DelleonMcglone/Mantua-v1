/**
 * Task 009 — `compare(game_id, as_of)`: the market, every registered model
 * and the 008 synthesis side by side — probability, gap to the market in
 * probability points and log-odds, synthesis weight, 007 verdict and the
 * forecast's time — plus the disagreement summary: the models' spread,
 * which side with the market (|gap| < 0.20 log-odds) and which are above
 * or below it, and whether the eligible models agree with each other. A
 * forecast newer than as_of is refused and listed with the missing ones.
 * Pure.
 */

import { disagreement } from "../synthesis/evidence.ts";
import { toLogit } from "../synthesis/terms.ts";
import type { Disagreement } from "../synthesis/types.ts";
import { MATERIAL } from "./classify.ts";

export interface ModelEntry {
  model: string;
  p: number | null;
  asOf: number | null;
  verdict: string;
  weight: number;
  eligible: boolean;
}

export interface CompareInput {
  gameId: string;
  asOf: number;
  decision: string;
  market: { p: number; asOf: number } | null;
  models: readonly ModelEntry[];
  synthesis: {
    p: number | null;
    version: string;
    evidence: boolean;
    interval: [number, number] | null;
  };
}

export interface Row {
  name: string;
  kind: "market" | "model" | "synthesis";
  p: number | null;
  asOf: number | null;
  gapPoints: number | null;
  gapLogit: number | null;
  weight: number | null;
  verdict: string | null;
}

export interface Comparison {
  gameId: string;
  asOf: number;
  decision: string;
  market: number | null;
  rows: Row[];
  spread: Disagreement | null;
  withMarket: string[];
  above: string[];
  below: string[];
  noForecast: string[];
  /** null with fewer than two eligible models forecasting. */
  eligibleAgree: boolean | null;
  synthesisVersion: string;
  evidence: boolean;
  synthesisGap: number | null;
}

export const ELIGIBLE_AGREE_RANGE = 0.05;

export function compareFrom(i: CompareInput): Comparison {
  const m = i.market && i.market.asOf <= i.asOf ? i.market.p : null;
  const gaps = (p: number | null) =>
    p === null || m === null
      ? { gapPoints: null, gapLogit: null }
      : { gapPoints: (p - m) * 100, gapLogit: toLogit(p) - toLogit(m) };
  const usable = i.models.filter((x) => x.p !== null && x.asOf !== null && x.asOf <= i.asOf);
  const rows: Row[] = [
    {
      name: "market",
      kind: "market",
      p: m,
      asOf: m === null ? null : (i.market?.asOf ?? null),
      gapPoints: m === null ? null : 0,
      gapLogit: m === null ? null : 0,
      weight: null,
      verdict: null,
    },
    ...usable.map((x) => ({
      name: x.model,
      kind: "model" as const,
      p: x.p,
      asOf: x.asOf,
      ...gaps(x.p),
      weight: x.weight,
      verdict: x.verdict,
    })),
    {
      name: "synthesis",
      kind: "synthesis",
      p: i.synthesis.p,
      asOf: i.asOf,
      ...gaps(i.synthesis.p),
      weight: null,
      verdict: null,
    },
  ];
  const side = (f: (g: number) => boolean) =>
    rows
      .filter((r) => r.kind === "model" && r.gapLogit !== null && f(r.gapLogit))
      .map((r) => r.name);
  const elig = usable.filter((x) => x.eligible).map((x) => x.p as number);
  const eligGaps = usable.filter((x) => x.eligible).map((x) => gaps(x.p).gapLogit);
  return {
    gameId: i.gameId,
    asOf: i.asOf,
    decision: i.decision,
    market: m,
    rows,
    spread: disagreement(usable.map((x) => x.p as number)),
    withMarket: side((g) => Math.abs(g) < MATERIAL),
    above: side((g) => g >= MATERIAL),
    below: side((g) => g <= -MATERIAL),
    noForecast: i.models.filter((x) => !usable.includes(x)).map((x) => x.model),
    eligibleAgree:
      elig.length < 2
        ? null
        : Math.max(...elig) - Math.min(...elig) <= ELIGIBLE_AGREE_RANGE &&
          (eligGaps.every((g) => (g ?? 0) >= 0) || eligGaps.every((g) => (g ?? 0) <= 0)),
    synthesisVersion: i.synthesis.version,
    evidence: i.synthesis.evidence,
    synthesisGap: gaps(i.synthesis.p).gapLogit,
  };
}
