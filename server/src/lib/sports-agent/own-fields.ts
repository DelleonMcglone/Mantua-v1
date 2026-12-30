/**
 * What the model is told of the Sports Agent's results that it may not read:
 * the user's own balance, limits and what came of an action they confirmed.
 * Each field is copied from Mantua's own record; `inference-gate/model-view.ts`
 * holds the form of every one and drops what does not fit.
 */

type Fields = Record<string, unknown>;
const record = (v: unknown): Fields =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {};

const trade = (o: Fields): Fields =>
  o["status"] === "pending"
    ? { state: "pending", received: null }
    : { state: "confirmed", received: o["received"] ?? null };

const VIEWS: Readonly<Record<string, (o: Fields) => Fields>> = {
  mantua_daily_brief: (o) => {
    const w = record(o["wallet"]);
    return {
      usdcBalance: w["usdcBalance"],
      dailyCapUsd: w["dailyCapUsd"],
      spentTodayUsd: w["spentTodayUsd"],
      remainingTodayUsd: w["remainingTodayUsd"],
    };
  },
  mantua_get_portfolio: (o) => ({
    balances: (Array.isArray(o["balances"]) ? (o["balances"] as unknown[]) : []).map((b) => ({
      symbol: record(b)["symbol"],
      balance: record(b)["balance"],
    })),
  }),
  mantua_get_performance: (o) => ({ trades: record(o["totals"])["trades"] }),
  mantua_execute_trade: trade,
  mantua_sell_position: trade,
  mantua_execute_combo: (o) => (typeof o["txHash"] === "string" ? { state: "confirmed" } : {}),
  mantua_execute_basket: (o) => {
    // An order whose end is not known is not a failed one: the user might place it again.
    const legs = Array.isArray(o["legs"]) ? (o["legs"] as unknown[]) : [];
    const unconfirmed = legs.filter((l) => record(l)["outcomeUnknown"] === true).length;
    const failed = o["failed"];
    return {
      filled: o["filled"],
      failed: typeof failed === "number" ? failed - unconfirmed : failed,
      unconfirmed,
    };
  },
};

export const SPORTS_AGENT_VIEWS: readonly string[] = Object.keys(VIEWS);

/** @returns Mantua's own fields of a result, or undefined when it has none */
export const ownFieldsOf = (tool: string, output: unknown, failed: boolean): unknown =>
  !failed && Object.hasOwn(VIEWS, tool) ? VIEWS[tool](record(output)) : undefined;
