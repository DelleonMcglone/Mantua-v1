/**
 * Whether a preview the model did not read (`display: "card"`) may offer its
 * Confirm button. The reply cannot say what is about to happen, so the card
 * must: which side of which game, how much, and to whom. Anything missing
 * gives the reader a sentence in place of the button. Pure.
 */
import { namedMarket, namedSide, type KnownNames } from "../analyze/facts/known-names.ts";
import { exactDollars, exactUnits } from "../analyze/facts/fact-words.ts";
import { arr, bps, num, rec, str, type Rec } from "../visualizations/guards.ts";

const NOT_NAMED = "Mantua could not name this game, so it cannot be confirmed here. Ask again.";
const NOT_READ =
  "Mantua could not show everything this would do, so it cannot be confirmed here. Ask again.";

const amount = (v: unknown): boolean => exactDollars(v) !== null && Number(v) > 0;
const units = (v: unknown): boolean => exactUnits(v) !== null && Number(v) > 0;
const jobNumber = (v: unknown): boolean => /^\d+$/.test(str(v) ?? "");
const address = (v: unknown): boolean => /^0x[0-9a-f]{40}$/i.test(str(v) ?? "");

function legs(value: unknown, key: "amount" | "amountUsdc", names: KnownNames): string | null {
  const all = arr(value).map(rec);
  if (all.length === 0 || !all.every((l) => l !== null && amount(l[key]))) return NOT_READ;
  return all.every((l) => namedSide(names, l?.["providerEventId"], l?.["outcomeIndex"]) !== null)
    ? null
    : "Mantua could not name every game in this order, so it cannot be confirmed here. Ask again.";
}

function exit(a: Rec, names: KnownNames): string | null {
  if (namedMarket(names, a["marketId"]) === null) return NOT_NAMED;
  const levels = [a["takeProfitBps"], a["stopBps"]].filter((v) => v !== undefined && v !== null);
  if (levels.length === 0)
    return "This exit has no price to take a profit at and none to stop at, so there is nothing to confirm. Ask again with a level.";
  return levels.every((v) => (bps(v) ?? 0) > 0) &&
    (a["side"] === "yes" || a["side"] === "no") &&
    amount(a["capUsd"])
    ? null
    : NOT_READ;
}

/** What each action must say before it can be confirmed. One not listed cannot be. */
const ACTIONS: Readonly<
  Partial<Record<string, (args: Rec, names: KnownNames) => boolean | string | null>>
> = {
  send: (a) => address(a["to"]) && amount(a["amount"]) && str(a["token"]) !== null,
  manage_wallet: (a) => num(a["dailyCapUsd"]) !== null && exactDollars(a["dailyCapUsd"]) !== null,
  mantua_arm_exit: exit,
  mantua_execute_basket: (a, names) => legs(a["legs"], "amount", names),
  create_job: (a) =>
    address(a["provider"]) &&
    address(a["evaluator"]) &&
    str(a["description"]) !== null &&
    (a["expiresInSeconds"] === undefined || (num(a["expiresInSeconds"]) ?? -1) >= 0),
  fund_job: (a) => jobNumber(a["jobId"]) && amount(a["amountUsdc"]),
  settle_job: (a) =>
    jobNumber(a["jobId"]) && (a["reason"] === undefined || str(a["reason"]) !== null),
};

/**
 * @param tool the tool whose preview it is
 * @param data the preview
 * @param names the conversation's names; only the server's own count
 * @returns why the card offers no Confirm, or null when it may
 */
export function confirmRefusal(tool: string, data: unknown, names: KnownNames): string | null {
  const d = rec(data);
  if (d === null || str(d["previewId"]) === null) return NOT_READ;
  switch (tool) {
    case "mantua_simulate_trade": {
      if (namedSide(names, d["providerEventId"], d["outcomeIndex"]) === null) return NOT_NAMED;
      const estimate = rec(d["estimate"]);
      return units(d["amountRaw"]) &&
        (d["direction"] === "buy" || d["direction"] === "sell") &&
        units(estimate?.["amountOut"]) &&
        exactUnits(estimate?.["amountOutMinimum"]) !== null
        ? null
        : NOT_READ;
    }
    case "mantua_simulate_basket":
      return legs(d["legs"], "amountUsdc", names);
    case "mantua_preview_action": {
      const args = rec(d["args"]);
      const said = args === null ? false : ACTIONS[str(d["tool"]) ?? ""]?.(args, names);
      return typeof said === "string" ? said : said === true || said === null ? null : NOT_READ;
    }
    default:
      return NOT_READ;
  }
}
