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
  exactDollars,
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
import {
  marketName,
  namedMarket,
  namedSide,
  sideName,
  type KnownNames,
} from "../analyze/facts/known-names.ts";
import { arr, count, num, rec, str, type Rec } from "../visualizations/guards.ts";

type Parts = Parameters<typeof card>[1];
type Detail = (data: Rec, names: KnownNames, args: Rec) => Parts;

const leagues = (v: unknown): string | null =>
  arr(v)
    .flatMap((l) => text(l)?.toUpperCase() ?? [])
    .join(", ") || null;

// ── previews: read before Confirm ───────────────────────────────────────────

/** Which side of which game, each on its own row; what has no name says so. */
const sideRows = (names: KnownNames, l: Rec): [string, string | null][] => {
  const s = namedSide(names, l["providerEventId"], l["outcomeIndex"]);
  return [
    ["Side", s?.side ?? sideName(names, l["providerEventId"], l["outcomeIndex"])],
    ["Game", s?.game ?? "Could not be named"],
  ];
};
const legSide = (names: KnownNames) => (l: Rec) =>
  namedSide(names, l["providerEventId"], l["outcomeIndex"])?.line ??
  `${sideName(names, l["providerEventId"], l["outcomeIndex"]) ?? "One side"}, game not named`;

const simulation: Detail = (data, names) => {
  const wallet = rec(data["walletPolicy"]);
  const market = rec(data["marketPolicy"]);
  const until = num(data["expiresAt"]);
  const silent = data["executable"] !== true && arr(data["blockers"]).length === 0;
  return {
    facts: silent ? ["This trade cannot be made right now."] : [],
    pairs: pairs([
      ...sideRows(names, data),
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
const HIDDEN = new Set(["confirmationId", "marketId", "marketIds", "providerEventId", "legs"]);

/** Any other action: each argument under its own name. */
function argumentPairs(args: Rec) {
  return pairs(
    Object.entries(args).flatMap(([key, v]): [string, string | null][] => {
      if (HIDDEN.has(key)) return [];
      const label = words(key.replace(/(Usd|Usdc|Bps)$/, "")) ?? "Detail";
      if (key.endsWith("Usd") || key.endsWith("Usdc")) return [[label, exactDollars(v)]];
      if (key.endsWith("Bps")) return [[label, chance(v)]];
      if (typeof v === "boolean") return [[label, v ? "Yes" : "No"]];
      return [[label, typeof v === "number" ? String(v) : str(v)]];
    }),
  );
}

/** A time in the largest unit that says it exactly. */
const lasting = (seconds: number): string =>
  seconds % 86_400 === 0
    ? counted(seconds / 86_400, "day")
    : seconds % 3600 === 0
      ? counted(seconds / 3600, "hour")
      : seconds % 60 === 0
        ? counted(seconds / 60, "minute")
        : counted(seconds, "second");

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
      return { pairs: pairs([["New daily cap", exactDollars(args["dailyCapUsd"])]]) };
    case "mantua_arm_exit": {
      const market = namedMarket(names, args["marketId"]);
      return {
        pairs: [
          ...pairs([
            ["Market", marketName(names, args["marketId"]) ?? "Could not be named"],
            ["Game", market?.game ?? null],
          ]),
          ...exitPairs(args),
          ...pairs([["Most it may move", exactDollars(args["capUsd"])]]),
        ],
        notes: ["Levels are the price of YES."],
      };
    }
    case "create_job": {
      const seconds = num(args["expiresInSeconds"]);
      return {
        pairs: [
          ...argumentPairs({ ...args, expiresInSeconds: null }),
          ...pairs([
            ["Expires after", seconds === null || seconds <= 0 ? "7 days" : lasting(seconds)],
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
            { label: "Leg", cell: legSide(names) },
            { label: "Amount", numeric: true, cell: (l) => exactDollars(l["amount"]) },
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

const trade: Detail = (data, names, args) => ({
  pairs: pairs([
    ["Market", marketName(names, data["marketId"] ?? args["marketId"])],
    ["Game", namedMarket(names, data["marketId"] ?? args["marketId"])?.game ?? null],
    ["Price paid or received", chance(data["effectivePriceBps"])],
    ["Price in the preview", chance(data["simulatedPriceBps"])],
  ]),
});

const basketPreview: Detail = (data, names) => ({
  pairs: pairs([["All legs together", exactDollars(data["totalUsdc"])]]),
  tables: table<Rec>(
    "Prices",
    [
      { label: "Leg", cell: legSide(names) },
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
    notes: [missing.length === 0 ? null : `Not in the list shown: ${missing.join(", ")}.`],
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
export function cardDetail(
  tool: string,
  data: unknown,
  names: KnownNames,
  args: Rec = {},
): FactCard | null {
  const d = rec(data);
  const read = DETAILS[tool];
  if (d === null || read === undefined) return null;
  const out = card("", read(d, names, args));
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

/** Sent, or perhaps sent, without an answer: the money may be spent. */
const UNFINISHED =
  /outcome pending|terminal state|not confirmed|timed? ?-?out|did not finish|fetch failed|socket|ECONN/i;
/** An error with ids or code in it, which is not for a reader. */
const TECHNICAL = /0x[0-9a-f]{8}|https?:|_|[{}<>]|\b(contract function|revert\w*|rpc|viem|sql)\b/i;
export const NOT_CONFIRMED =
  "Mantua could not confirm whether this went through. Look at your portfolio and activity before you ask for it again.";

function failedLeg(l: Rec): { unknown?: true; error: string } {
  const error = text(l["error"]);
  if (l["outcomeUnknown"] === true || str(l["txHash"]) !== null || UNFINISHED.test(error ?? ""))
    return { unknown: true, error: NOT_CONFIRMED };
  return {
    error: error === null || TECHNICAL.test(error) ? "This order did not go through." : error,
  };
}

/** The result as its card reads it: ids it would print replaced by names. */
export function withNames(tool: string, data: unknown, names: KnownNames): unknown {
  const d = rec(data);
  if (d === null) return data;
  if (tool === "mantua_simulate_basket" || tool === "mantua_execute_basket") {
    return {
      ...d,
      legs: arr(d["legs"]).map((raw) => {
        const l = rec(raw);
        // The model wrote the label, so it never says which side the leg is on.
        return l === null
          ? raw
          : { ...l, label: legSide(names)(l), ...(l["status"] === "failed" ? failedLeg(l) : {}) };
      }),
    };
  }
  const fill = rec(d["fill"]);
  return tool === "mantua_paper_trade" && fill !== null
    ? { ...d, fill: { ...fill, externalMarketId: null } }
    : data;
}
