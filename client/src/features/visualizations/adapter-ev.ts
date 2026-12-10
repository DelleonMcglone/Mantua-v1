/**
 * Task 118 — the expected-value calculator's starting values, from a
 * pregame `mantua_analyze_market` result.
 *
 * The price is an open Mantua pool's (executable only while its price is
 * recent, pool.ts), else the sportsbook line marked as a reference. The probability is
 * Mantua's only while the slot serves a model; when it serves the market
 * consensus there is no independent probability, so the field starts
 * empty and says why. Nothing here places or prepares an order.
 */
import { bps, ok, rec, str } from "./guards.ts";
import { poolLabel, poolPrice } from "./pool.ts";
import type { Adapter } from "./visualization-types.ts";
import type { EvSeed, EvSimulator } from "./visualization-types-p1.ts";

/** `mantua_analyze_market` → a seeded calculator for the analysed team. */
export const evAdapter: Adapter = (data) => {
  if (!ok(data)) return [];
  const outcome = str(data["team"]);
  if (!outcome || rec(data["brief"])?.["status"] !== "pregame") return [];
  const raw = poolPrice(data["market"]);
  const pool = raw?.open ? raw : null;
  const book = bps(rec(data["bookLine"])?.["impliedProbabilityBps"]);
  const price: EvSeed =
    pool !== null
      ? { bps: pool.bps, label: poolLabel(pool) }
      : book !== null
        ? { bps: book, label: "Sportsbook line, vig removed: a reference, no trade fills at it" }
        : { bps: null, label: "This analysis carries no price: enter one" };
  // Without any price there is nothing to start a calculation from.
  if (price.bps === null) return [];
  const production = rec(data["production"]);
  const model =
    production?.["source"] === "model" ? bps(rec(data["analysis"])?.["probabilityBps"]) : null;
  const name = str(production?.["model"]);
  const probability: EvSeed =
    model !== null
      ? { bps: model, label: `Mantua model${name ? ` (${name})` : ""}: an estimate` }
      : {
          bps: null,
          label:
            "Mantua is serving the market consensus for this game, so there is no model probability: enter your own",
        };
  const id = str(rec(data["game"])?.["providerEventId"]) ?? outcome;
  const out: EvSimulator = {
    kind: "ev_simulator",
    id: `ev_simulator:${id}:${outcome}`,
    title: `Expected value calculator: ${outcome} to win`,
    outcome,
    price,
    probability,
    priceExecutable: pool?.executable === true,
    source: "Mantua analysis; the figures below are arithmetic on the inputs shown",
    asOf: null,
    notes: [
      "Gross, before fees and slippage. The probability is an estimate, not a fact: on past seasons Mantua's model has not beaten the closing line.",
      "A calculator only. It places no order; a trade has its own preview and confirm step.",
    ],
  };
  return [out];
};
