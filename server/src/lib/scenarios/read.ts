/**
 * Task 019 — scenarios from stored data: the scenario context of one
 * contract at as_of, `run_scenario(contract_ids, overrides, as_of)` for
 * the owner's own scenarios, and the standard table. Everything is read;
 * nothing is written, and every result is hypothetical.
 *
 * No information model is wired today: the only probability in use is the
 * market consensus, which prices player status itself, and Task 004's
 * models (which value a quarterback) run offline and are not approved. A
 * status override is therefore refused with that explanation; the effect
 * can be given directly as a probability or a log-odds shift.
 */

import type { DB } from "../../db/client.ts";
import { accuracyReport } from "../costs/accuracy.ts";
import { storedAccuracyRows } from "../costs/accuracy-read.ts";
import { costModelFromDb, versionsOf } from "../costs/store.ts";
import type { CostModel } from "../ev/costs.ts";
import { evaluate } from "../ev/evaluate.ts";
import { readEvInputs } from "../ev/ev-inputs-read.ts";
import { recentActivity } from "../liquidity/reliability-read.ts";
import { getConsensus } from "../odds/read.ts";
import type { PortfolioState } from "../sizing/portfolio.ts";
import { readSettings, settingsAt, type SettingsVersion } from "../sizing/settings.ts";
import { FILL_HORIZON_MS } from "../uncertainty/constants.ts";
import { bucketOf } from "../uncertainty/price.ts";
import { bookProbsAt } from "../uncertainty/read.ts";
import type { ScenarioContext } from "./apply.ts";
import { runScenario, type Scenario } from "./engine.ts";
import { readOnce } from "../venue-data/read-once.ts";
import { validateOverrides } from "./schema.ts";
import { standardScenarios, type StandardExtras } from "./standard.ts";
import { scenarioTable } from "./table.ts";

const WEEK = 7 * 86_400_000;

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param asOf unix ms
 * @param costs Task 016's cost model
 * @param side yes (default), or no: the other outcome token of the market
 * @returns the context, or null when the contract or its game is unknown
 */
export async function scenarioContext(
  db: DB,
  contractId: string,
  asOf: number,
  costs: CostModel,
  side: "yes" | "no" = "yes",
): Promise<ScenarioContext | null> {
  const inputs = await readEvInputs(db, contractId, side, 1, asOf, costs);
  if (!inputs) return null;
  const venue = inputs.spec?.spec.identity.venue ?? "polymarket";
  const next = (await versionsOf(db, venue))
    .filter((v) => v.validFrom > asOf)
    .sort((a, b) => a.validFrom - b.validFrom)
    .at(0);
  let consensus: ScenarioContext["consensus"] = null;
  if (inputs.probability?.source === "signal") {
    const c = await getConsensus(db, inputs.game.gameId, new Date(asOf));
    if (c)
      consensus = {
        source: "consensus",
        pHome: Number(c.homeProb),
        asOf: c.asOf.getTime(),
        books: c.bookCount,
        bookProbs: await bookProbsAt(db, inputs.game.gameId, c.asOf, c.noVigMethod),
      };
  }
  return { inputs, consensus, info: null, nextFeesAt: next?.validFrom ?? null };
}

type Accuracy = ReturnType<typeof accuracyReport>;
/** In-flight and settled reads: parallel calls in one hour share one read. */
const accuracyCache = new Map<string, Promise<Accuracy>>();
/**
 * Task 016's accuracy comparison for a venue over the last week, read once
 * per venue and hour, a batch of contracts' books at a time.
 */
function venueAccuracy(db: DB, venue: string, asOf: number): Promise<Accuracy> {
  const key = `${venue}:${String(Math.floor(asOf / 3_600_000))}`;
  const read = () =>
    storedAccuracyRows(db, venue, asOf - WEEK, asOf, FILL_HORIZON_MS, () => null, [100]).then(
      accuracyReport,
    );
  return readOnce(accuracyCache, key, read, 64);
}

/** The measured extras of the standard set: the recent spread high and Task 016's cost error for this book. */
export async function standardExtras(db: DB, ctx: ScenarioContext): Promise<StandardExtras> {
  const i = ctx.inputs;
  const venue = i.spec?.spec.identity.venue ?? "polymarket";
  const recent = await recentActivity(db, venue, i.contractId, i.asOf);
  const [bid, ask] = [i.book?.bids.at(0)?.[0], i.book?.asks.at(0)?.[0]];
  const level = bucketOf(bid === undefined || ask === undefined ? null : Number(ask) - Number(bid));
  const acc = await venueAccuracy(db, venue, i.asOf);
  const group = acc.groups.find((g) => g.liquidity === level);
  return {
    spreadHigh: recent.spreadHigh,
    slippageHighCents:
      group && group.n >= 30 ? Math.round(group.meanAbsError * 10_000) / 100 : null,
    uncertainPlayers: [],
    bearishModelPHome: null,
  };
}

const settingsFor = (asOf: number, versions?: readonly SettingsVersion[]): SettingsVersion => {
  const v = settingsAt(versions ?? readSettings().versions, asOf);
  if (!v) throw new Error("no risk settings in force at as_of");
  return v;
};

/**
 * The owner's own scenario on a set of contracts.
 * @param db the Drizzle client
 * @param contractIds the YES contracts
 * @param scenario the scenario (a saved one, or ad hoc overrides with an id and version)
 * @param asOf unix ms
 * @param portfolio the portfolio state
 * @param versions the risk settings versions (the committed ones when omitted)
 * @returns one hypothetical result per contract, or the validation errors for it
 */
export async function runScenarioAt(
  db: DB,
  contractIds: readonly string[],
  scenario: Scenario,
  asOf: number,
  portfolio: PortfolioState,
  versions?: readonly SettingsVersion[],
) {
  const costs = await costModelFromDb(db);
  const v = settingsFor(asOf, versions);
  const out = [];
  for (const id of contractIds) {
    const ctx = await scenarioContext(db, id, asOf, costs);
    if (!ctx) {
      out.push({ contractId: id, errors: ["unknown contract or game"], result: null });
      continue;
    }
    const id2 = ctx.inputs.spec?.spec.identity;
    const errors = validateOverrides(scenario.overrides, {
      teams: id2
        ? [id2.homeTeamKey, id2.awayTeamKey].filter((t): t is string => typeof t === "string")
        : [],
      roster: null,
      hasInformationModel: ctx.info !== null,
      hasConsensus: ctx.consensus !== null,
      hasNextFees: ctx.nextFeesAt !== null,
    });
    out.push({
      contractId: id,
      errors,
      result: errors.length === 0 ? runScenario(ctx, scenario, portfolio, v) : null,
    });
  }
  return out;
}

/**
 * The standard scenario table of one contract.
 * @returns the table, or null when the contract or its game is unknown
 */
export async function scenarioTableAt(
  db: DB,
  contractId: string,
  asOf: number,
  portfolio: PortfolioState,
  versions?: readonly SettingsVersion[],
) {
  const ctx = await scenarioContext(db, contractId, asOf, await costModelFromDb(db));
  if (!ctx) return null;
  const set = standardScenarios(ctx, evaluate(ctx.inputs), await standardExtras(db, ctx));
  return scenarioTable(ctx, set, portfolio, settingsFor(asOf, versions));
}
