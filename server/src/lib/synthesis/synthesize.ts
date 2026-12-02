/**
 * Task 008 — `synthesize(game_id, as_of)`: one game's consolidated
 * probability from a registered synthesis version. It returns the market,
 * the synthesized probability with its 95% interval, the edge, each
 * eligible model's weight, term and contribution in log-odds, every
 * exclusion and why, the models' disagreement, the evidence flag and the
 * version. Only data at or before as_of is used: a market or forecast newer
 * than as_of is refused. Without a market there is no probability; the
 * engine never synthesizes from models alone. With no eligible model the
 * output is the market consensus, and the note says so.
 */

import { synthP } from "./combine.ts";
import { measure } from "../uncertainty/measure.ts";
import { excluded } from "../uncertainty/sources.ts";
import { probInterval, synthesisUncertainty } from "../uncertainty/weight-bootstrap.ts";
import { disagreement, evidenceFlag } from "./evidence.ts";
import { termOf } from "./terms.ts";
import type {
  CandidateForecast,
  Contribution,
  Exclusion,
  SynthesisOutput,
  SynthesisVersion,
} from "./types.ts";

export interface MarketPoint {
  p: number;
  asOf: number;
}

/** Pure core: everything is already loaded. */
export function synthesizeFrom(
  v: SynthesisVersion,
  gameId: string,
  asOf: number,
  market: MarketPoint | null,
  forecasts: Readonly<Partial<Record<string, CandidateForecast>>>,
): SynthesisOutput {
  const excluded: Exclusion[] = [...v.gate.excluded];
  const empty = { contributions: [], disagreement: null, evidence: false };
  const head = { gameId, asOf, version: v.id, decision: v.decision };
  if (!market || market.asOf > asOf)
    return {
      ...head,
      ...empty,
      market: null,
      marketAsOf: null,
      p: null,
      interval: null,
      uncertainty: null,
      edge: null,
      excluded,
      note: market
        ? "market newer than as_of refused: no market, no synthesized probability"
        : "no market at the decision time: no synthesized probability",
    };
  const m = market.p;
  const known = { ...head, market: m, marketAsOf: market.asOf, excluded };
  if (v.gate.eligible.length === 0)
    return {
      ...known,
      ...empty,
      p: m,
      interval: [m, m],
      uncertainty: marketOnly(m),
      edge: 0,
      note: `No model passed the Task 007 gate (${v.gate.reportId}): the synthesis is the market consensus.`,
    };
  const usable: Record<string, CandidateForecast> = {};
  for (const model of v.gate.eligible) {
    const f = forecasts[model];
    if (f && f.asOf !== undefined && f.asOf > asOf)
      excluded.push({ model, reason: "forecast newer than as_of refused (term dropped)" });
    else if (!f)
      excluded.push({
        model,
        reason: "no forecast for this game (term dropped, weights not renormalized)",
      });
    else usable[model] = f;
  }
  const terms: Record<string, number> = {};
  const contributions: Contribution[] = [];
  for (const model of Object.keys(usable)) {
    const t = termOf(model, usable[model], m);
    const weight = v.weights.w[model] ?? 0;
    terms[model] = t.value ?? 0;
    contributions.push({
      model,
      weight,
      term: terms[model],
      contribution: weight * terms[model],
      note: t.note,
    });
  }
  const p = synthP(v.weights, m, terms);
  const allZero = Object.values(v.weights.w).every((w) => w === 0);
  const interval = v.samples.length
    ? probInterval(v.samples, m, terms)
    : allZero
      ? ([p, p] as [number, number])
      : null;
  const evidence = evidenceFlag(interval, m, v.gate.eligible.length);
  return {
    ...known,
    p,
    interval,
    uncertainty: v.samples.length || allZero ? synthesisUncertainty(v.samples, m, terms, p) : null,
    edge: p - m,
    contributions,
    disagreement: disagreement(Object.values(usable).map((f) => f.p)),
    evidence,
    note: evidence
      ? "The 95% interval excludes the market: evidence to disagree with the market."
      : "The 95% interval includes the market: no evidence to disagree; the gap is not an edge.",
  };
}

/** A market-only synthesis: the consensus, its own uncertainty measured where it is priced. */
const marketOnly = (m: number) =>
  measure(
    {
      pHome: m,
      tie: 0,
      sources: [
        excluded(
          "estimation",
          "the market consensus as given: its book disagreement is measured where the consensus is priced (Task 015 consensus sources)",
        ),
        excluded("model", "no eligible model"),
      ],
      draws: 1,
      seed: 0,
    },
    (d) => d.pHome,
  );

export interface SynthDeps {
  version: SynthesisVersion;
  /** The market at or before as_of. */
  market: (gameId: string, asOf: number) => Promise<MarketPoint | null>;
  /** An eligible model's forecast at or before as_of. */
  forecast: (model: string, gameId: string, asOf: number) => Promise<CandidateForecast | null>;
}

/** Loads the market and the eligible models' forecasts as of `asOf`, then synthesizes. */
export async function synthesize(
  gameId: string,
  asOf: number,
  deps: SynthDeps,
): Promise<SynthesisOutput> {
  const market = await deps.market(gameId, asOf);
  const forecasts: Record<string, CandidateForecast> = {};
  for (const model of deps.version.gate.eligible) {
    const f = await deps.forecast(model, gameId, asOf);
    // an undated forecast cannot prove it predates as_of, so it is refused like a late one
    if (f) forecasts[model] = { ...f, asOf: f.asOf ?? Infinity };
  }
  return synthesizeFrom(deps.version, gameId, asOf, market, forecasts);
}
