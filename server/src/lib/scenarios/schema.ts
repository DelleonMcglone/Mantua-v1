/**
 * Task 019 — the scenario override schema. A scenario is a named,
 * versioned set of overrides applied on top of the data at as_of; every
 * field is hypothetical. `validateOverrides` rejects unknown fields,
 * impossible values, overrides that conflict, and overrides the context
 * cannot honour (a team not in the game, a player not on the roster, a
 * status override with no information model to translate it).
 *
 *   p_home_set            P(home) outright, in (0, 1)
 *   p_home_logit_shift    a shift of P(home) in log-odds, |x| ≤ 5
 *   probability_source    "consensus": the market is right (zero edge)
 *   payout_percentile     10 or 25: the payout probability at that
 *                         percentile of Task 015's distribution
 *   qb_status             { TEAM: "out" | "plays" }
 *   player_status         { "TEAM:Player Name": "out" | "plays" }
 *   price_shift_cents     the book moves against a buyer by this many
 *                         cents before the fill (−20 to 50)
 *   depth_multiplier      displayed depth × this (0 to 10)
 *   spread_widen_to       the spread widens to this (0 < x ≤ 0.5)
 *   fee_schedule          "next": the announced next fee version
 *   contract_outcome      "tie" | "postponed" | "void": the P&L if so
 */

export type Status = "out" | "plays";
export interface Overrides {
  p_home_set?: number;
  p_home_logit_shift?: number;
  probability_source?: "consensus";
  payout_percentile?: 10 | 25;
  qb_status?: Record<string, Status>;
  player_status?: Record<string, Status>;
  price_shift_cents?: number;
  depth_multiplier?: number;
  spread_widen_to?: number;
  fee_schedule?: "next";
  contract_outcome?: "tie" | "postponed" | "void";
}

export const FIELDS = [
  "p_home_set",
  "p_home_logit_shift",
  "probability_source",
  "payout_percentile",
  "qb_status",
  "player_status",
  "price_shift_cents",
  "depth_multiplier",
  "spread_widen_to",
  "fee_schedule",
  "contract_outcome",
] as const;

/** What an override is checked against. */
export interface ValidationContext {
  /** The two teams of the game (team keys or abbreviations as the context uses them). */
  teams: readonly string[];
  /** Team → players on its roster, when known. */
  roster: Readonly<Record<string, readonly string[]>> | null;
  hasInformationModel: boolean;
  hasConsensus: boolean;
  hasNextFees: boolean;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const statuses = (v: unknown): v is Record<string, Status> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((s) => s === "out" || s === "plays");

/**
 * @param o the overrides as given (untrusted)
 * @param ctx what they are checked against
 * @returns every problem found; empty when the overrides are valid
 */
export function validateOverrides(o: unknown, ctx: ValidationContext): string[] {
  if (typeof o !== "object" || o === null || Array.isArray(o))
    return ["overrides must be an object"];
  const x = o as Record<string, unknown>;
  const errs: string[] = [];
  for (const k of Object.keys(x))
    if (!(FIELDS as readonly string[]).includes(k)) errs.push(`unknown field: ${k}`);
  const bad = (k: string, why: string) => errs.push(`${k}: ${why}`);
  if ("p_home_set" in x && !(num(x["p_home_set"]) && x["p_home_set"] > 0 && x["p_home_set"] < 1))
    bad("p_home_set", "a probability must be strictly between 0 and 1");
  if (
    "p_home_logit_shift" in x &&
    !(num(x["p_home_logit_shift"]) && Math.abs(x["p_home_logit_shift"]) <= 5)
  )
    bad("p_home_logit_shift", "must be a number between −5 and 5");
  if ("probability_source" in x && x["probability_source"] !== "consensus")
    bad("probability_source", 'only "consensus" is supported');
  if (x["probability_source"] === "consensus" && !ctx.hasConsensus)
    bad("probability_source", "no market consensus at as_of");
  if ("payout_percentile" in x && x["payout_percentile"] !== 10 && x["payout_percentile"] !== 25)
    bad("payout_percentile", "must be 10 or 25");
  if (
    "price_shift_cents" in x &&
    !(num(x["price_shift_cents"]) && x["price_shift_cents"] >= -20 && x["price_shift_cents"] <= 50)
  )
    bad("price_shift_cents", "must be between −20 and 50");
  if (
    "depth_multiplier" in x &&
    !(num(x["depth_multiplier"]) && x["depth_multiplier"] >= 0 && x["depth_multiplier"] <= 10)
  )
    bad("depth_multiplier", "must be between 0 and 10");
  if (
    "spread_widen_to" in x &&
    !(num(x["spread_widen_to"]) && x["spread_widen_to"] > 0 && x["spread_widen_to"] <= 0.5)
  )
    bad("spread_widen_to", "must be above 0 and at most 0.5");
  if ("fee_schedule" in x && x["fee_schedule"] !== "next")
    bad("fee_schedule", 'only "next" is supported');
  if (x["fee_schedule"] === "next" && !ctx.hasNextFees)
    bad("fee_schedule", "no later fee schedule version has been announced");
  if (
    "contract_outcome" in x &&
    !["tie", "postponed", "void"].includes(String(x["contract_outcome"]))
  )
    bad("contract_outcome", 'must be "tie", "postponed" or "void"');
  for (const k of ["qb_status", "player_status"] as const) {
    if (!(k in x)) continue;
    const v = x[k];
    if (!statuses(v)) {
      bad(k, 'must map names to "out" or "plays"');
      continue;
    }
    if (!ctx.hasInformationModel)
      bad(
        k,
        "no information model translates a player's status for this probability (the market consensus prices status itself): give the effect as p_home_logit_shift or p_home_set",
      );
    for (const key of Object.keys(v)) {
      // "TEAM:Player Name": team keys such as nfl:BUF contain a colon, so the last one separates
      const cut = key.lastIndexOf(":");
      const team = k === "qb_status" ? key : key.slice(0, Math.max(cut, 0));
      const player = k === "qb_status" ? null : key.slice(cut + 1);
      if (!ctx.teams.includes(team)) bad(k, `${team || key} is not a team in this game`);
      else if (
        player !== null &&
        (player === "" || (ctx.roster && !(ctx.roster[team] ?? []).includes(player)))
      )
        bad(k, `${player || key} is not on the ${team} roster`);
    }
  }
  const prob = [
    "p_home_set",
    "p_home_logit_shift",
    "probability_source",
    "payout_percentile",
  ].filter((k) => k in x);
  if (prob.includes("p_home_set") && prob.length > 1)
    errs.push(
      `conflicting overrides: p_home_set fixes the probability, so it cannot be combined with ${prob.filter((k) => k !== "p_home_set").join(", ")}`,
    );
  if (prob.includes("probability_source") && prob.includes("payout_percentile"))
    errs.push(
      "conflicting overrides: probability_source and payout_percentile both replace the probability",
    );
  return errs;
}
