/**
 * Task 020 — `assess_trade(contract_id, side, as_of)` and the slate
 * version, from stored data. The facts come from Task 019's scenario
 * context and standard table (which run Tasks 013–018 on the live inputs)
 * through `factsOf`; the call is `assess` under the rules version in
 * force at as_of. Read-only; no order is placed or prepared.
 */

import { riskResponsesAt } from "../risk/responses-read.ts";
import { callWith, sizingWith, type ActiveResponse } from "../risk/responses.ts";
import { asFact } from "../exposure/fit.ts";
import { exposureToolsAt } from "../exposure/fit-read.ts";
import type { DB } from "../../db/client.ts";
import { costModelFromDb } from "../costs/store.ts";
import type { CostModel } from "../ev/costs.ts";
import { evaluate } from "../ev/evaluate.ts";
import { slateScope } from "../ev/slate.ts";
import type { ScenarioContext } from "../scenarios/apply.ts";
import { scenarioContext, standardExtras } from "../scenarios/read.ts";
import { standardScenarios } from "../scenarios/standard.ts";
import { scenarioTable } from "../scenarios/table.ts";
import { opportunityOf } from "../sizing/size-read.ts";
import { paperPortfolio, type PortfolioState } from "../sizing/portfolio.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";
import { withResearch } from "./research-facts.ts";
import { assess } from "./call.ts";
import { factsOf, type History } from "./facts-read.ts";
import { readRules, rulesAt } from "./rules.ts";
import type { Assessment, Facts } from "./types.ts";

export interface AssessOpts {
  portfolio?: PortfolioState;
  costs?: CostModel;
  history?: History;
  versionsAsOf?: number;
  /** Task 026: the risk policy's responses in force; none when omitted. */
  responses?: ActiveResponse[];
}
/** The assessment with the scenario table and the live inputs it was read from (Task 021 reads these too). */
export interface Detailed {
  assessment: Assessment;
  facts: Facts;
  table: ReturnType<typeof scenarioTable>;
  inputs: ScenarioContext["inputs"];
}

/**
 * @param db the Drizzle client
 * @param contractId the YES contract
 * @param side yes, or no (the other outcome token)
 * @param asOf unix ms
 * @param opts the portfolio (paper capital when omitted), the cost model, the liquidity history,
 *   and `versionsAsOf`: a replay of an earlier time applies the settings and rules in force then
 *   when they existed, and the caller may name a later time whose versions to apply instead
 * @returns the assessment and the facts it was made from, or null when the contract or game is unknown
 */
export async function assessDetailed(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  asOf: number,
  opts: AssessOpts = {},
): Promise<Detailed | null> {
  const inForce = settingsAt(readSettings().versions, opts.versionsAsOf ?? asOf);
  // Task 026: a drawdown or loss response reduces or stops the sizes, and may change the call
  const settings = inForce && opts.responses ? sizingWith(inForce, opts.responses) : inForce;
  const rules = rulesAt(readRules(), opts.versionsAsOf ?? asOf);
  if (!settings || !rules) throw new Error("no risk settings or call rules in force at as_of");
  const ctx = await scenarioContext(
    db,
    contractId,
    asOf,
    opts.costs ?? (await costModelFromDb(db)),
    side,
  );
  if (!ctx) return null;
  const pf = opts.portfolio ?? paperPortfolio(readSettings().paperCapitalUsd);
  // Task 024: every scenario sizes with the exposure check; the portfolio-fit item reads it
  const tools = await exposureToolsAt(
    db,
    [ctx.inputs.game.gameId, ...pf.positions().map((p) => p.gameId)],
    asOf,
  );
  if (tools) ctx.exposureFit = tools.fitFor;
  const table = scenarioTable(
    ctx,
    standardScenarios(ctx, evaluate(ctx.inputs), await standardExtras(db, ctx)),
    pf,
    settings,
  );
  const base = factsOf(ctx, table, settings.settings.minNetEvPerDollar, opts.history);
  const size = table.base.recommendedContracts;
  const sized =
    tools && size > 0
      ? { ...base, exposure: asFact(tools.checkAt(opportunityOf(ctx.inputs), pf, size)) }
      : base;
  const facts = await withResearch(db, sized); // Task 030 rule R-2
  const made = assess(facts, rules);
  const assessment = opts.responses ? callWith(made, opts.responses) : made;
  return { assessment, facts, table, inputs: ctx.inputs };
}

/**
 * `assess_trade`: the assessment and the facts it was made from.
 * @returns null when the contract or game is unknown
 */
export async function assessTrade(
  db: DB,
  contractId: string,
  side: "yes" | "no",
  asOf: number,
  opts: AssessOpts = {},
): Promise<{ assessment: Assessment; facts: Facts } | null> {
  const d = await assessDetailed(db, contractId, side, asOf, opts);
  return d && { assessment: d.assessment, facts: d.facts };
}

/** The week's slate: every mapped winner contract assessed and grouped by call (actionable by conservative net EV per dollar, waits by trigger time). */
export async function assessSlate(
  db: DB,
  asOf: number,
  opts: { portfolio?: PortfolioState; history?: History; responses?: ActiveResponse[] } = {},
) {
  const costs = await costModelFromDb(db);
  // Task 026: the paper portfolio's risk policy responses, read once for the slate
  const responses = opts.responses ?? (await riskResponsesAt(db, "paper", asOf));
  const all: { assessment: Assessment; facts: Facts }[] = [];
  for (const id of (await slateScope(db, asOf)).contractIds) {
    const a = await assessTrade(db, id, "yes", asOf, { ...opts, costs, responses });
    if (a) all.push(a);
  }
  const of = (call: Assessment["call"]) =>
    all.filter((x) => x.assessment.call === call).map((x) => x.assessment);
  return {
    asOf,
    all,
    actionable: of("Actionable").sort(
      (a, b) => (b.rankKey ?? -Infinity) - (a.rankKey ?? -Infinity),
    ),
    wait: of("Wait").sort((a, b) => (a.wait?.at ?? 0) - (b.wait?.at ?? 0)),
    investigate: of("Investigate"),
    pass: of("Pass"),
    note:
      of("Actionable").length === 0
        ? "No actionable opportunity on this slate. That is a normal result."
        : null,
    venues: "one venue priced (D-164 approves Polymarket only): there is no cheaper venue to note",
  };
}
