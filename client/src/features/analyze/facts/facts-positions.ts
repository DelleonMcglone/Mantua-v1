/**
 * The agent wallet's holdings as facts: its positions, its latest activity,
 * and its record market by market. Pure.
 */
import { count, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { card, pairs, rowsOf, table, type FactAdapter, type FactTable } from "./fact-card.ts";
import {
  chance,
  contracts,
  dollars,
  easternDay,
  easternTime,
  profit,
  statusWords,
  text,
  words,
} from "./fact-words.ts";
import { marketName, type KnownNames } from "./known-names.ts";

/** Every position: which side, how much, and what it is worth now. */
export function positionTable(value: unknown, heading = "Positions"): FactTable[] {
  return table<Rec>(
    heading,
    [
      { label: "Position", cell: (p) => text(p["label"]) },
      { label: "Side held", cell: (p) => str(p["side"])?.toUpperCase() ?? null },
      { label: "Contracts", numeric: true, cell: (p) => contracts(p["tokens"]) },
      { label: "Price now", numeric: true, cell: (p) => chance(p["impliedProbBps"]) },
      { label: "Price paid", numeric: true, cell: (p) => chance(p["entryPriceBps"]) },
      { label: "Value", numeric: true, cell: (p) => dollars(p["valueUsd"]), always: true },
      { label: "Profit or loss", numeric: true, cell: (p) => profit(p["pnlUsd"]), always: true },
      { label: "Market", cell: (p) => statusWords(str(p["state"])?.toLowerCase()) },
      { label: "Game starts", cell: (p) => easternTime(p["startsAt"]) },
    ],
    rowsOf(value, (p) => (text(p["label"]) === null ? null : p)) ?? [],
  );
}

/** Why a value is missing from the positions, or null when none is. */
export function unpricedNote(totals: Rec | null): string | null {
  const n = count(totals?.["unpriced"]) ?? 0;
  return n === 0
    ? null
    : `${String(n)} ${n === 1 ? "position has" : "positions have"} no price now and ${n === 1 ? "is" : "are"} left out of the value.`;
}

/** `mantua_get_position` → the positions in the market asked for. */
export const positions: FactAdapter = (data) => {
  const totals = rec(data["totals"]);
  if (!Array.isArray(data["positions"]) || totals === null) return null;
  const tables = positionTable(data["positions"]);
  const held = data["positions"].length;
  // Every row was damaged: that is not the same as holding nothing.
  if (held > 0 && tables.length === 0) return null;
  return card("Your position", {
    facts:
      held === 0
        ? [
            "The agent wallet holds no position in this market. A trade that has just gone through can take a few seconds to appear.",
          ]
        : [],
    pairs:
      held > 1
        ? pairs([
            ["Total value", dollars(totals["valueUsd"])],
            ["Total profit or loss", profit(totals["pnlUsd"])],
          ])
        : [],
    tables,
    notes: [unpricedNote(totals)],
  });
};

/** The amount a transfer moved, from its stored details. */
function amountOf(params: Rec | null): string | null {
  const amount = text(params?.["amountDecimal"]);
  const symbol = text(params?.["symbol"]);
  return amount === null || symbol === null ? null : `${amount} ${symbol}`;
}

/** The wallet's latest activity. */
export const activityTable = (value: unknown): FactTable[] =>
  table<Rec>(
    "Latest activity",
    [
      { label: "When", cell: (t) => easternTime(t["createdAt"]) },
      { label: "What", cell: (t) => words(t["action"]) },
      { label: "Amount", numeric: true, cell: (t) => amountOf(rec(t["params"])) },
      {
        label: "Value",
        numeric: true,
        cell: (t) => dollars(str(t["usdValue"]) === null ? t["usdValue"] : Number(t["usdValue"])),
      },
      { label: "Result", cell: (t) => words(t["outcome"]) },
    ],
    rowsOf(value, (t) => (words(t["action"]) === null ? null : t)) ?? [],
    { collapsed: true },
  );

const OUTCOME: Readonly<Partial<Record<string, string>>> = {
  resolved_win: "Won",
  resolved_loss: "Lost",
  voided: "Void",
  open: "Open",
};
const SOURCES: readonly (readonly [string, string])[] = [
  ["agent_chat", "in this chat"],
  ["hedge_strategy", "by an armed exit or hedge"],
  ["user", "by you"],
];

/** `mantua_get_performance` → what the totals are made of. */
export function performanceParts(data: Rec, names: KnownNames | undefined) {
  const totals = rec(data["totals"]);
  const back = num(totals?.["returnOnResolvedCost"]);
  const by = rec(totals?.["bySource"]);
  const made = SOURCES.flatMap(([key, said]) => {
    const n = count(by?.[key]) ?? 0;
    return n === 0 ? [] : [`${String(n)} ${said}`];
  });
  return {
    pairs: pairs([
      ["Settled markets", count(totals?.["resolvedMarkets"])?.toString() ?? null],
      ["Return on settled markets", back === null ? null : `${(back * 100).toFixed(1)}%`],
      ["Trades", count(totals?.["trades"])?.toString() ?? null],
      ["Trades made", made.join(", ") || null],
    ]),
    tables: table<Rec>(
      "Market by market",
      [
        {
          label: "Market",
          cell: (m) => {
            const on = easternDay(m["lastTradeAt"]);
            return (
              marketName(names, m["marketId"]) ??
              (on === null ? "Market" : `Market last traded ${on}`)
            );
          },
        },
        { label: "Result", cell: (m) => OUTCOME[str(m["status"]) ?? ""] ?? null },
        { label: "Paid", numeric: true, cell: (m) => dollars(m["costUsd"]) },
        { label: "Sold for", numeric: true, cell: (m) => dollars(m["proceedsUsd"]) },
        { label: "Paid out", numeric: true, cell: (m) => dollars(m["payoutUsd"]) },
        { label: "Profit or loss", numeric: true, cell: (m) => profit(m["realizedPnlUsd"]) },
        { label: "Trades", numeric: true, cell: (m) => count(m["trades"])?.toString() ?? null },
      ],
      rowsOf(data["markets"], (m) => m) ?? [],
    ),
  };
}
