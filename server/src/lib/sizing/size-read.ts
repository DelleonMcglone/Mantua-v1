/**
 * Task 018 — `size_position(contract_id, side, as_of, portfolio,
 * settings)` and the slate version, from stored data at as_of. An
 * opportunity is built from Task 014's inputs: every size is evaluated by
 * Tasks 014–016 (`evaluate` with the cost model), the liquidity label and
 * conservative capacity are Task 017's, the limits are the Task 013
 * spec's, and the settings are the version in force at as_of. Read-only;
 * no order is placed or prepared.
 */

import { sizingWith } from "../risk/responses.ts";
import type { ActiveResponse } from "../risk/status.ts";
import type { DB } from "../../db/client.ts";
import { costModelFromDb } from "../costs/store.ts";
import type { CostModel } from "../ev/costs.ts";
import { readEvInputs } from "../ev/ev-inputs-read.ts";
import { slateScope } from "../ev/slate.ts";
import type { PortfolioState } from "./portfolio.ts";
import { readSettings, settingsAt, type SettingsVersion } from "./settings.ts";
import type { FitFor } from "./exposure-fit.ts";
import { opportunityOf } from "./opportunity.ts";
import { sizeOne } from "./size.ts";
import { sizeSlate } from "./slate.ts";
import { NOTE, type Opportunity, type SizeResult } from "./types.ts";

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
  fitFor?: FitFor,
  responses?: readonly ActiveResponse[],
): Promise<SizeResult | null> {
  const i = await readEvInputs(db, contractId, side, 1, asOf, costs ?? (await costModelFromDb(db)));
  if (!i) return null;
  const inForce = settingsAt(versions, asOf);
  const v = inForce && responses ? sizingWith(inForce, responses) : inForce;
  const o = opportunityOf(i);
  return v
    ? sizeOne(o, portfolio, v, undefined, fitFor?.(o, portfolio))
    : noSettings(contractId, side, i.game.gameId);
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
  fitFor?: FitFor,
  responses?: readonly ActiveResponse[],
) {
  const inForce = settingsAt(versions, asOf);
  const v = inForce && responses ? sizingWith(inForce, responses) : inForce;
  if (!v) return null;
  const costs = await costModelFromDb(db);
  const opps: Opportunity[] = [];
  for (const id of (await slateScope(db, asOf)).contractIds) {
    const i = await readEvInputs(db, id, "yes", 1, asOf, costs);
    if (i) opps.push(opportunityOf(i));
  }
  return sizeSlate(opps, portfolio, v, undefined, fitFor);
}

export { opportunityOf };
