/**
 * What a card of the Sports Agent leaves to the reply's words, as facts to
 * draw inside the same card. Used only when the model did not read the
 * result (`display: "card"`) and so cannot say it. Pure.
 */
import { card, pairs, rowsOf, table, type FactCard } from "../analyze/facts/fact-card.ts";
import {
  chance,
  contracts,
  counted,
  dollars,
  easternTime,
  profit,
  text,
  words,
} from "../analyze/facts/fact-words.ts";
import { exitPairs } from "../analyze/facts/facts-account.ts";
import { missingTeams, sourceSilence } from "../analyze/facts/facts-markets.ts";
import {
  activityTable,
  performanceParts,
  positionTable,
  unpricedNote,
} from "../analyze/facts/facts-positions.ts";
import { gameName, marketName, sideName, type KnownNames } from "../analyze/facts/known-names.ts";
import { arr, count, num, rec, str, type Rec } from "../visualizations/guards.ts";

type Parts = Parameters<typeof card>[1];
type Detail = (data: Rec, names: KnownNames) => Parts;

const leagues = (v: unknown): string | null =>
  arr(v)
    .flatMap((l) => text(l)?.toUpperCase() ?? [])
    .join(", ") || null;

// ── previews: read before Confirm ───────────────────────────────────────────

const simulation: Detail = (data, names) => {
  const wallet = rec(data["walletPolicy"]);
  const market = rec(data["marketPolicy"]);
  const until = num(data["expiresAt"]);
  const silent = data["executable"] !== true && arr(data["blockers"]).length === 0;
  return {
    facts: silent ? ["This trade cannot be made right now."] : [],
    pairs: pairs([
      ["Game", gameName(names, data["providerEventId"])],
      ["Side", sideName(names, data["providerEventId"], data["outcomeIndex"])],
      ["Agent wallet", dollars(wallet?.["usdcBalance"])],
      ["Your limit for one trade", dollars(market?.["maxStakePerTradeUsd"])],
      [
        "Preview valid until",
        data["executable"] === true && until !== null && until > 0 && until < 8e15
          ? easternTime(new Date(until).toISOString())
          : null,
      ],
    ]),
  };
};

/** Arguments that only the server reads. */
const HIDDEN = new Set([
  "confirmationId",
  "marketId",
  "marketIds",
  "providerEventId",
  "legs",
  "reason",
]);

/** Any other action: each argument under its own name. */
function argumentPairs(args: Rec) {
  return pairs(
    Object.entries(args).flatMap(([key, v]): [string, string | null][] => {
      if (HIDDEN.has(key)) return [];
      const label = words(key.replace(/(Usd|Usdc|Bps)$/, "")) ?? "Detail";
      if (key.endsWith("Usd") || key.endsWith("Usdc"))
        return [[label, dollars(typeof v === "string" ? Number(v) : v)]];
      if (key.endsWith("Bps")) return [[label, chance(v)]];
      if (typeof v === "boolean") return [[label, v ? "Yes" : "No"]];
      return [[label, typeof v === "number" ? String(v) : text(v)]];
    }),
  );
}

const preview: Detail = (data, names) => {
  const args = rec(data["args"]) ?? {};
  switch (data["tool"]) {
    case "send": {
      const amount =
        typeof args["amount"] === "number" ? String(args["amount"]) : text(args["amount"]);
      return {
        pairs: pairs([
          ["Amount", amount === null ? null : `${amount} ${text(args["token"]) ?? ""}`.trim()],
          ["To", str(args["to"])],
        ]),
      };
    }
    case "manage_wallet":
      return { pairs: pairs([["New daily cap", dollars(args["dailyCapUsd"])]]) };
    case "mantua_arm_exit":
      return {
        pairs: [
          ...pairs([
            ["Market", marketName(names, args["marketId"]) ?? "The market you asked about"],
          ]),
          ...exitPairs(args),
          ...pairs([["Most it may move", dollars(args["capUsd"])]]),
        ],
      };
    case "create_job": {
      const seconds = num(args["expiresInSeconds"]);
      return {
        pairs: [
          ...argumentPairs({ ...args, expiresInSeconds: null }),
          ...pairs([
            [
              "Expires after",
              seconds === null ? null : counted(+(seconds / 3600).toFixed(1), "hour"),
            ],
          ]),
        ],
      };
    }
    default: {
      const legs = rowsOf(args["legs"], (l) => l) ?? [];
      return {
        pairs: argumentPairs(args),
        tables: table<Rec>(
          "Legs",
          [
            {
              label: "Side",
              cell: (l) => sideName(names, l["providerEventId"], l["outcomeIndex"]),
            },
            { label: "Game", cell: (l) => gameName(names, l["providerEventId"]) },
            { label: "Amount", numeric: true, cell: (l) => dollars(l["amountUsdc"]) },
          ],
          legs,
        ),
      };
    }
  }
};

// ── results ─────────────────────────────────────────────────────────────────

const paperTrade: Detail = (data) => {
  if (data["placed"] === true) {
    return { pairs: pairs([["Price read", easternTime(rec(data["fill"])?.["priceTimestamp"])]]) };
  }
  const quote = rec(data["quote"]);
  const policy = rec(data["policy"]);
  return {
    pairs: pairs([
      ["Game", text(quote?.["matchup"])],
      ["Side", text(quote?.["outcomeLabel"])],
      ["Paper trades", policy?.["enabled"] === false ? "Turned off" : null],
      ["Largest paper trade", dollars(policy?.["maxStakePerTradeUsd"])],
      ["Paper budget a day", dollars(policy?.["dailyBudgetUsd"])],
    ]),
  };
};

const paperPortfolio: Detail = (data) => {
  const a = rec(data["analytics"]);
  if (data["portfolio"] === null || a === null) return {};
  return {
    pairs: pairs([
      ["Total profit or loss", profit(a["totalPnlUsdc"])],
      ["Value of open positions", dollars(a["openValueUsdc"])],
    ]),
    tables: [
      ...table<Rec>(
        "Every paper position",
        [
          { label: "Position", cell: (p) => text(p["outcomeLabel"]) },
          { label: "State", cell: (p) => paperState(p) },
          { label: "Contracts", numeric: true, cell: (p) => contracts(p["contracts"]) },
          { label: "Price paid", numeric: true, cell: (p) => chance(p["entryPriceBps"]) },
          { label: "Price now", numeric: true, cell: (p) => chance(p["markBps"]) },
          { label: "Cost", numeric: true, cell: (p) => dollars(p["costUsdc"]) },
          { label: "Value", numeric: true, cell: (p) => dollars(p["markValueUsdc"]) },
          {
            label: "Profit or loss",
            numeric: true,
            cell: (p) =>
              profit(p["status"] === "open" ? p["unrealizedPnlUsdc"] : p["realizedPnlUsdc"]),
          },
          { label: "Pays if it wins", numeric: true, cell: (p) => dollars(p["payoutIfWinUsdc"]) },
          { label: "Game starts", cell: (p) => easternTime(p["eventStartsAt"]) },
        ],
        rowsOf(data["positions"], (p) => (text(p["outcomeLabel"]) === null ? null : p)) ?? [],
      ),
      ...table<Rec>(
        "Latest paper trades",
        [
          { label: "When", cell: (f) => easternTime(f["createdAt"]) },
          { label: "Trade", cell: (f) => words(f["direction"]) },
          { label: "Side", cell: (f) => text(f["outcomeLabel"]) },
          { label: "Amount", numeric: true, cell: (f) => dollars(f["usdc"]) },
          { label: "Price", numeric: true, cell: (f) => chance(f["fillPriceBps"]) },
          { label: "Fee", numeric: true, cell: (f) => dollars(f["feeUsdc"]) },
          { label: "Thesis", cell: (f) => text(f["thesis"]) },
        ],
        rowsOf(data["fills"], (f) => (text(f["outcomeLabel"]) === null ? null : f)) ?? [],
        { collapsed: true },
      ),
    ],
  };
};
const paperState = (p: Rec): string | null =>
  p["won"] === true ? "Won" : p["won"] === false ? "Lost" : words(p["status"]);

const trade: Detail = (data, names) => ({
  pairs: pairs([
    ["Market", marketName(names, data["marketId"])],
    ["Price paid or received", chance(data["effectivePriceBps"])],
    ["Price in the preview", chance(data["simulatedPriceBps"])],
  ]),
});

const basketPreview: Detail = (data) => ({
  tables: table<Rec>(
    "Prices",
    [
      { label: "Leg", cell: (l) => text(l["label"]) },
      { label: "Market price", numeric: true, cell: (l) => chance(l["priceBps"]) },
      { label: "Your price", numeric: true, cell: (l) => chance(l["effectivePriceBps"]) },
      {
        label: "Price impact",
        numeric: true,
        cell: (l) => {
          const n = num(l["priceImpactBps"]);
          return n === null ? null : `${(n / 100).toFixed(2)}%`;
        },
      },
    ],
    rowsOf(data["legs"], (l) => l) ?? [],
  ),
});

const comparison: Detail = (data) => {
  const missing = missingTeams(data);
  const hours = count(data["windowHours"]);
  return {
    tables: table<Rec>(
      "Behind the ratings",
      [
        { label: "Side", cell: (r) => text(r["team"]) },
        { label: "Confidence", cell: (r) => words(r["confidence"]) },
        { label: "Liquidity", numeric: true, cell: (r) => dollars(r["liquidityUsdc"]) },
      ],
      rowsOf(data["rows"], (r) => (text(r["team"]) === null ? null : r)) ?? [],
    ),
    notes: [
      missing.length === 0
        ? null
        : `No game was found for ${missing.join(", ")}${hours === null ? "" : ` in the next ${counted(hours, "hour")}`}.`,
    ],
  };
};

const brief: Detail = (data) => {
  const held = rec(data["positions"]);
  const top = arr(held?.["top"]);
  const all = count(held?.["count"]) ?? top.length;
  return {
    pairs: pairs([
      ["Spent today", dollars(rec(data["wallet"])?.["spentTodayUsd"])],
      ["Leagues the agent may trade", leagues(rec(data["policy"])?.["allowedLeagues"])],
    ]),
    tables: positionTable(top, all > top.length ? "Largest positions" : "Positions"),
    notes: [unpricedNote(held)],
  };
};

const portfolio: Detail = (data) => {
  const held = data["marketPositions"];
  return {
    facts:
      Array.isArray(held) && held.length === 0
        ? ["The agent wallet holds no market positions."]
        : [],
    tables: [...positionTable(held), ...activityTable(data["recentTransactions"])],
    notes: [unpricedNote(rec(data["marketTotals"]))],
  };
};

const transfer: Detail = (data) => ({
  pairs: pairs([
    ["To", str(data["to"])],
    ["Value", dollars(data["usdValue"])],
  ]),
});

const posts: Detail = (data) => ({
  notes: [sourceSilence("X", data["x"]), sourceSilence("Reddit", data["reddit"])],
});

const DETAILS: Readonly<Partial<Record<string, Detail>>> = {
  mantua_simulate_trade: simulation,
  mantua_preview_action: preview,
  mantua_simulate_basket: basketPreview,
  mantua_paper_trade: paperTrade,
  mantua_get_paper_portfolio: paperPortfolio,
  mantua_execute_trade: trade,
  mantua_sell_position: trade,
  mantua_compare_markets: comparison,
  mantua_daily_brief: brief,
  mantua_get_performance: (data, names) => performanceParts(data, names),
  mantua_get_portfolio: portfolio,
  get_portfolio: (data) => ({ tables: activityTable(data["recentTransactions"]) }),
  send: transfer,
  mantua_social_posts: posts,
};

/** Cards that ask for a Confirm: what is confirmed is read above the button. */
export const DETAIL_FIRST: ReadonlySet<string> = new Set([
  "mantua_simulate_trade",
  "mantua_preview_action",
  "mantua_simulate_basket",
]);

/** The rest of a result its card draws in part, or null when nothing is left. */
export function cardDetail(tool: string, data: unknown, names: KnownNames): FactCard | null {
  const d = rec(data);
  const read = DETAILS[tool];
  if (d === null || read === undefined) return null;
  const out = card("", read(d, names));
  return out.pairs.length + out.facts.length + out.tables.length + out.notes.length === 0
    ? null
    : out;
}

/** What a preview is of, after "Preview · ". */
const ACTION: Readonly<Partial<Record<string, string>>> = {
  send: "send from your agent wallet",
  manage_wallet: "change the daily cap",
  mantua_arm_exit: "arm an exit",
  mantua_execute_basket: "place these orders",
  create_job: "create a job",
  fund_job: "fund a job",
  settle_job: "settle a job",
};
export const actionTitle = (tool: string): string =>
  ACTION[tool] ?? words(tool.replace(/^mantua_/, ""))?.toLowerCase() ?? "action";

/** The result as its card reads it: ids it would print replaced by names. */
export function withNames(tool: string, data: unknown, names: KnownNames): unknown {
  const d = rec(data);
  if (d === null) return data;
  if (tool === "mantua_simulate_basket" || tool === "mantua_execute_basket") {
    return {
      ...d,
      legs: arr(d["legs"]).map((raw) => {
        const l = rec(raw);
        if (l === null || text(l["label"]) !== null) return raw;
        const side = sideName(names, l["providerEventId"], l["outcomeIndex"]) ?? "One side";
        const game = gameName(names, l["providerEventId"]);
        return { ...l, label: game === null ? side : `${side}, ${game}` };
      }),
    };
  }
  const fill = rec(d["fill"]);
  return tool === "mantua_paper_trade" && fill !== null
    ? { ...d, fill: { ...fill, externalMarketId: null } }
    : data;
}
