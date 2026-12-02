/**
 * Task 015 — the uncertainty of a contract's payout probability and of its
 * EV at the fill, from one joint simulation (Task 014 uses this; it has no
 * interval code of its own). Per draw: P(home) from the estimation, model
 * and input shifts in log-odds; the tie and regulation-tie rates from the
 * contract source; the payout probability under the contract's own rules
 * (Task 013, so a void on a tie follows the drawn tie rate); the fill price
 * moved by the price source; EV per contract at that price (Task 014's
 * formula). With Task 016's costs, net EV subtracts the fixed costs (fees,
 * expected delay, other) in every draw; the delay's spread is the price
 * source, so it is counted once. Pure and seeded.
 */

import { payoutProbability } from "../contract-spec/payout.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { REGULATION_TIE_RATE, TIE_RATE } from "../contract-spec/rates.ts";
import { evAtFill } from "../ev/formula.ts";
import { DEFAULT_DRAWS, DEFAULT_SEED, FILL_HORIZON_MS } from "./constants.ts";
import { measure } from "./measure.ts";
import type { Bucket } from "./price.ts";
import { empiricalSource, excluded } from "./sources.ts";
import {
  consensusEstimation,
  consensusInput,
  contractSource,
  modelSource,
  priceSource,
  stalenessSource,
} from "./sources-named.ts";
import type { Draw, Source, SourceName, Uncertainty } from "./types.ts";

export interface EvUncertaintyInput {
  spec: ContractSpec;
  seasonType: "REG" | "POST";
  pHome: number;
  averagePrice: number;
  probability:
    | { kind: "consensus"; books: readonly number[]; ageHours: number }
    | { kind: "signal"; samples: readonly number[]; ageHours: number };
  price: {
    risk: { sd: number; pairs: number; bucket: Bucket } | null;
    filled: number;
    size: number;
  };
  /** Task 016: fixed costs per contract (fees, expected delay, other) subtracted in every draw. */
  costPerContract?: number;
  draws?: number;
  seed?: number;
  disabled?: ReadonlySet<SourceName>;
}

const clamp = (x: number): number => Math.min(Math.max(x, 0.001), 0.999);

/** @param i the contract, the probability's evidence, the fill and the price history */
export function evSources(i: EvUncertaintyInput): Source[] {
  const seed = i.seed ?? DEFAULT_SEED;
  const pr = i.probability;
  const t = i.spec.edge.tie;
  const ot = i.spec.event.overtimeIncluded;
  const partial =
    i.price.filled < i.price.size
      ? `; partial fill: ${String(i.price.filled)} of ${String(i.price.size)} contracts fillable at as_of`
      : "";
  const r = i.price.risk;
  return [
    pr.kind === "consensus"
      ? consensusEstimation(pr.books, i.pHome, seed)
      : empiricalSource(
          "estimation",
          pr.samples,
          i.pHome,
          `the weight fit (${String(pr.samples.length)} refits)`,
        ),
    pr.kind === "consensus"
      ? excluded("model", "the market consensus: no model")
      : modelSource([{ p: i.pHome, weight: 1 }], i.pHome),
    pr.kind === "consensus" ? consensusInput(pr.ageHours) : stalenessSource(pr.ageHours),
    r
      ? {
          ...priceSource(
            r.sd,
            r.pairs,
            `best-ask movement over ${String(FILL_HORIZON_MS / 60_000)} minutes, ${r.bucket} books (${String(r.pairs)} measured steps)${partial}`,
          ),
        }
      : excluded("price", `no stored top-of-book history before as_of${partial}`),
    contractSource({
      seasonType: i.seasonType,
      overtimeExcluded: ot.status === "known" && !ot.value,
      voidsOnTie: t.status === "known" && t.value.kind === "void",
    }),
  ];
}

/**
 * @param i the inputs
 * @returns the payout probability's and the EV's uncertainty objects, or null when the payout is unsupported
 */
export function evUncertainty(
  i: EvUncertaintyInput,
): { payout: Uncertainty; ev: Uncertainty; net: Uncertainty | null } | null {
  const pay = (d: Draw) =>
    payoutProbability(i.spec, {
      homeWin: (1 - d.tie) * d.pHome,
      awayWin: (1 - d.tie) * (1 - d.pHome),
      tie: d.tie,
      tieSource: "historical",
      regulationTie: d.regTie,
    });
  const tie = i.seasonType === "POST" ? TIE_RATE.postseason.rate : TIE_RATE.regularSeason.rate;
  const spec = {
    pHome: i.pHome,
    tie,
    regTie: REGULATION_TIE_RATE.rate,
    sources: evSources(i),
    draws: i.draws ?? DEFAULT_DRAWS,
    seed: i.seed ?? DEFAULT_SEED,
    ...(i.disabled ? { disabled: i.disabled } : {}),
  };
  const centre = pay({ pHome: i.pHome, tie, regTie: REGULATION_TIE_RATE.rate, priceShift: 0 });
  if (!centre.supported) return null;
  const e = (d: Draw) => {
    const p = pay(d);
    return p.supported ? p : centre;
  };
  const ev = (d: Draw) => {
    const p = e(d);
    return evAtFill(
      {
        payoutProbability: p.expectedPayout,
        pVoid: p.pVoid,
        voidRefund: p.pVoid > 0 ? "cost" : null,
      },
      { averagePrice: clamp(i.averagePrice + d.priceShift), filledContracts: 1 },
    ).perContract;
  };
  const k = i.costPerContract;
  const noPrice = new Set<SourceName>([...(i.disabled ?? []), "price"]);
  return {
    payout: measure({ ...spec, disabled: noPrice }, (d) => e(d).expectedPayout),
    ev: measure(spec, ev),
    net: k === undefined ? null : measure(spec, (d) => ev(d) - k),
  };
}
