/**
 * Task 018 — `size_position(contract_id, side, as_of, portfolio,
 * settings)` and the slate version, from stored data at as_of. An
 * opportunity is built from Task 014's inputs: every size is evaluated by
 * Tasks 014–016 (`evaluate` with the cost model), the liquidity label and
 * conservative capacity are Task 017's, the limits are the Task 013
 * spec's, and the settings are the version in force at as_of. Read-only;
 * no order is placed or prepared.
 */

import type { DB } from "../../db/client.ts";
import type { Field } from "../contract-spec/model.ts";
import { costModelFromDb } from "../costs/store.ts";
import type { CostModel } from "../ev/costs.ts";
import { evaluate, type EvInputs, type EvResult } from "../ev/evaluate.ts";
import { readEvInputs } from "../ev/ev-inputs-read.ts";
import { slateScope } from "../ev/slate.ts";
import { liquidityOf, SEARCH_DRAWS } from "../liquidity/ev-liquidity.ts";
import type { PortfolioState } from "./portfolio.ts";
import { readSettings, settingsAt, type SettingsVersion } from "./settings.ts";
import { sizeOne } from "./size.ts";
import { sizeSlate } from "./slate.ts";
import { NOTE, type Opportunity, type Quote, type SizeResult } from "./types.ts";

/** Task 014–016's result at one size, reduced to what sizing reads. */
function quoteOf(x: EvResult): Quote | null {
  if (!x.evaluable || !x.price.complete) return null;
  const e = x.netEv ?? x.ev;
  // the net effective price: average fill + fees + other costs (the delay is a forecast, not a charge)
  const charged = (x.costs?.components ?? [])
    .filter((c) => c.name === "fees" || c.name === "other")
    .reduce((a, c) => a + c.perContract, 0);
  const u = x.payout.uncertainty.intervals;
  return {
    label: x.label,
    netEv: e.perContract,
    low: e.interval.low,
    high: e.interval.high,
    price: x.price.averagePrice + charged,
    notRefunded: charged,
    pCentral: x.payout.probability,
    p25: u["50"][0],
    p10: u["80"][0],
    pVoid: x.payout.pVoid,
  };
}

/**
 * @param i Task 014's inputs at as_of, with the cost model
 * @returns the opportunity sizing reads
 */
export function opportunityOf(i: EvInputs): Opportunity {
  const t = i.spec?.spec.trading;
  const known = (f: Field<number> | undefined): number | null =>
    f?.status === "known" ? f.value : null;
  const minOrder = known(t?.minOrderSize) ?? 1;
  const base = evaluate({ ...i, size: minOrder });
  const liq = liquidityOf({ ...i, size: minOrder }, base);
  const outcome = i.spec?.spec.identity.outcome;
  const memo = new Map<number, Quote | null>();
  return {
    contractId: i.contractId,
    side: i.side,
    venue: i.spec?.spec.identity.venue ?? "",
    gameId: i.game.gameId,
    teamKey: outcome?.kind === "winner" ? outcome.teamKey : "unknown",
    asOf: i.asOf,
    minOrder,
    maxOrder: known(t?.maxOrderSize),
    positionLimit: known(t?.positionLimit),
    liquidityLabel: base.evaluable ? base.liquidity.label : "not tradeable",
    conservativeCapacity: liq?.capacity.conservative ?? 0,
    at: (size) => {
      if (!memo.has(size)) memo.set(size, quoteOf(evaluate({ ...i, size, draws: SEARCH_DRAWS })));
      return memo.get(size) ?? null;
    },
    sources: {
      evResult: base.evaluable ? base.sources.probability : null,
      specVersion: i.spec?.version ?? null,
      bookReceivedAt: i.book?.receivedAt ?? null,
      costModel: i.costs?.id ?? null,
      liquidityLabel: base.evaluable ? base.liquidity.label : null,
      conservativeCapacity: liq?.capacity.conservative ?? null,
    },
  };
}

const noSettings = (contractId: string, side: "yes" | "no", gameId: string): SizeResult => ({
  contractId,
  side,
  gameId,
  contracts: 0,
  dollars: 0,
  pctOfCapital: 0,
  reason: "no risk settings in force at as_of",
  bindingLimit: "no risk settings in force at as_of",
  chain: null,
  risk: null,
  sensitivity: null,
  rankKey: -Infinity,
  sources: {},
  note: NOTE,
});

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes, or no (the other outcome token of the market)
 * @param asOf unix ms
 * @param portfolio the portfolio state at as_of
 * @param versions the risk settings versions (the committed ones when omitted)
 * @param costs Task 016's cost model (loaded when omitted)
 * @returns the recommendation, or null when the contract or its game is unknown
 */
export async function sizePosition(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  asOf: number,
  portfolio: PortfolioState,
  versions: readonly SettingsVersion[] = readSettings().versions,
  costs?: CostModel,
): Promise<SizeResult | null> {
  const i = await readEvInputs(db, contractId, side, 1, asOf, costs ?? (await costModelFromDb(db)));
  if (!i) return null;
  const v = settingsAt(versions, asOf);
  return v ? sizeOne(opportunityOf(i), portfolio, v) : noSettings(contractId, side, i.game.gameId);
}

/**
 * The week's slate, sized together: every mapped winner contract of the
 * games kicking off in the next seven days (each outcome token bought as
 * YES, which covers both sides of each market).
 * @param db the Drizzle client
 * @param asOf unix ms
 * @param portfolio the portfolio state at as_of
 * @param versions the risk settings versions (the committed ones when omitted)
 * @returns the slate sizing, or null when no settings are in force at as_of
 */
export async function sizeSlateAt(
  db: DB,
  asOf: number,
  portfolio: PortfolioState,
  versions: readonly SettingsVersion[] = readSettings().versions,
) {
  const v = settingsAt(versions, asOf);
  if (!v) return null;
  const costs = await costModelFromDb(db);
  const opps: Opportunity[] = [];
  for (const id of (await slateScope(db, asOf)).contractIds) {
    const i = await readEvInputs(db, id, "yes", 1, asOf, costs);
    if (i) opps.push(opportunityOf(i));
  }
  return sizeSlate(opps, portfolio, v);
}
