/**
 * B4: Mantua's own fields of each tool's result, for a model that may not
 * read the rest (`inference-gate/model-view.ts` holds the form of each and
 * the gate checks it). Only ids and states of the user's own workflow, the
 * risk policy as written and settings the owner made are taken. Nothing here
 * reads a price, a figure of the portfolio, a call or a name, and no yes or
 * no that would give one away: a preview's "blocked", an order's state, a
 * limit's use and a decision's "settled" are left out for that reason.
 *
 * The policy and the settings are read from their own files, not from the
 * tool's result: a limit in dollars is a share of an equity valued from a
 * venue's prices.
 */

import { approvedModelSignals, readEligibility } from "../ev/signal.ts";
import { VIEW_STEPS } from "../inference-gate/model-view.ts";
import { limitsAt } from "../risk/policy.ts";
import { readSettings, settingsAt } from "../sizing/settings.ts";

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields => (v !== null && typeof v === "object" ? (v as Fields) : {});
const list = (v: unknown): Fields[] => (Array.isArray(v) ? v.map(fields) : []);
const take = (o: Fields, keys: readonly string[]): Fields =>
  Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

const taken = (s: Fields): boolean => (VIEW_STEPS as readonly unknown[]).includes(s["kind"]);
const decision = (v: Fields): Fields => {
  const d = fields(v["decision"]);
  return {
    ...take(v, ["next", "openIn"]),
    id: d["id"],
    steps: list(v["timeline"])
      .filter(taken)
      .slice(-40)
      .map((s) => take(s, ["at", "kind"])),
    previews: list(v["previews"])
      .slice(-20)
      .map((p) => take(p, ["id", "expiresAt", "expired"])),
  };
};
const preview = (p: Fields): Fields => take(p, ["id", "expiresAt", "confirmIn"]);

/** The risk policy in force, as the owner wrote it: shares of equity, no dollars. */
export function policyFields(now: number): Fields {
  const l = limitsAt(now);
  return {
    ...take(l as unknown as Fields, [
      "policyVersion",
      "maxPctPerPosition",
      "maxPctPerGame",
      "maxPctPerTeam",
      "maxPctPerDay",
      "maxPctPerWeek",
      "maxPctNflExposure",
      "maxLossPctPerDay",
      "maxLossPctPerWeek",
      "maxLossPctPerSeason",
      "weeklyRiskBudgetPct",
      "warnLevel",
      "totalKellyBudget",
      "maxKellyStake",
    ]),
    drawdownResponses: l.drawdownResponses.map((r) =>
      take(r as unknown as Fields, ["level", "response", "kellyMultiplier"]),
    ),
  };
}

/** How many model signals the owner's list approves (D-163): with none, no contract can be Actionable. */
const signals = (): Fields => ({
  approvedModelSignals: approvedModelSignals(readEligibility()),
});

const VIEWS: Readonly<Record<string, (output: Fields, now: number) => Fields | undefined>> = {
  find_contract: (o) => take(o, ["match", "game", "contract"]),
  risk_status: (_o, now) => ({ policy: policyFields(now) }),
  size_position: (_o, now) =>
    settingsAt(readSettings().versions, now)?.settings.mode === "no_trades"
      ? { sizing: "no_trades" }
      : undefined,
  assess_contract: signals,
  expected_value: signals,
  slate_opportunities: signals,
  paper_orders: (o) => ({
    orders: list(o["orders"]).map((x) => ({
      ...take(x, ["id", "side", "kind"]),
      previewId: x["previewId"] ?? null,
    })),
  }),
  create_preview: preview,
  decisions: (o) =>
    Array.isArray(o["decisions"])
      ? { decisions: list(o["decisions"]).map((d) => take(d, ["id", "next", "openIn"])) }
      : decision(o),
  open_decision: (o) => ({ resumed: o["resumed"], ...decision(o) }),
  decision_step: (o) => {
    // Refused: the step did not run, and the sentence that says why is on the screen.
    // The same for a step whose module reported an error: it is not "done".
    const { error } = fields(o["result"]);
    if (o["refused"] !== undefined || (error !== undefined && error !== null)) return undefined;
    const made = o["step"] === "preview" ? preview(fields(o["result"])) : {};
    return {
      ...take(o, ["decisionId", "step", "openIn"]),
      ...(made["id"] === undefined ? {} : { preview: made }),
    };
  },
};

/** The tools a view of which carries fields; the gate's list is the same (tested). */
export const VIEWED_TOOLS: readonly string[] = Object.keys(VIEWS);

/** @returns Mantua's own fields of a tool's result, or undefined when it has none */
export const ownFieldsOf = (tool: string, output: unknown, now: number): unknown =>
  Object.hasOwn(VIEWS, tool) ? VIEWS[tool](fields(output), now) : undefined;
