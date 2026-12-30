/**
 * What the reader has set up with the Sports Agent, as facts: the limits,
 * a refused change to the daily cap, a position's size, the armed exits and
 * the jobs. Pure.
 */
import { arr, bps, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import {
  card,
  pairs,
  rowsOf,
  table,
  type FactAdapter,
  type FactCard,
  type FactTable,
} from "./fact-card.ts";
import {
  chance,
  contracts,
  dollars,
  easternTime,
  profit,
  statusWords,
  text,
  words,
} from "./fact-words.ts";
import { marketName, namedMarket } from "./known-names.ts";

// ── limits ──────────────────────────────────────────────────────────────────

/** A setting's value in the unit its name ends in. */
function settingValue(key: string, v: unknown): string | null {
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (Array.isArray(v)) return v.flatMap((x) => text(x) ?? []).join(", ") || "All";
  const n = num(v);
  if (n === null) return words(v);
  if (key.endsWith("Usd")) return dollars(n);
  if (key.endsWith("Bps")) return n === 0 ? "None" : chance(n);
  if (key.endsWith("Minutes")) return n === 0 ? "None" : `${String(n)} minutes`;
  return String(n);
}
const settings = (heading: string, v: unknown): FactTable[] =>
  table(
    heading,
    [
      { label: "Setting", cell: ([key]) => words(key.replace(/(Usd|Bps|Minutes)$/, "")) },
      { label: "Value", numeric: true, cell: ([key, value]) => settingValue(key, value) },
    ],
    Object.entries(rec(v) ?? {}),
    { collapsed: true },
  );

/** `mantua_get_policy` → the limits the reader has set on the agent. */
export const agentPolicy: FactAdapter = (data) => {
  const status = words(data["status"]);
  const most = dollars(data["maxStakePerTradeUsd"]);
  if (status === null || most === null) return null;
  const leagues = arr(data["allowedLeagues"]).flatMap((l) => text(l)?.toUpperCase() ?? []);
  return card("Your limits on the agent", {
    pairs: pairs([
      ["Agent", status],
      ["Largest trade", most],
      ["Risk level", words(data["riskLevel"])],
      ["Leagues", leagues.join(", ") || "All"],
      ["Trades without asking", data["autoTradeEnabled"] === true ? "Allowed" : "Not allowed"],
      ["Last changed", easternTime(data["updatedAt"])],
    ]),
    tables: [
      ...settings("Combos", data["combo"]),
      ...settings("Paper trades", data["paper"]),
      ...settings("Hedges", data["hedge"]),
    ],
    notes: ["Only you can change these, in Portfolio, under Agent."],
  });
};

/** `manage_wallet` when it refused to raise the daily cap. */
export const walletRefusal: FactAdapter = (data) => {
  if (data["status"] !== "cap_raise_rejected") return null;
  const asked = dollars(data["requestedDailyCapUsd"]);
  return card("Daily cap not raised", {
    facts: [
      `The cap goes up only when you type the new amount yourself${asked === null ? "" : `, for example: raise my daily cap to ${asked.replace(/\.00$/, "")}`}. A spoken message cannot raise it.`,
    ],
    pairs: pairs([
      ["Daily cap now", dollars(data["currentDailyCapUsd"])],
      ["Asked for", asked],
    ]),
  });
};

// ── size and exits ──────────────────────────────────────────────────────────

/** `mantua_size_position` → what a stake buys, and what a move is worth. */
export const positionSize: FactAdapter = (data) => {
  const risk = dollars(data["riskUsdc"]);
  const price = chance(data["entryPriceBps"]);
  const size = contracts(data["contracts"]);
  if (risk === null || price === null || size === null) return null;
  return card(`Position size: ${risk} at ${price}`, {
    pairs: pairs([
      ["Contracts", size],
      ["Most you can lose", dollars(data["maxLossUsdc"])],
      ["Most you can win", dollars(data["maxProfitUsdc"])],
      ["Chance needed to break even", chance(data["breakevenWinProbabilityBps"])],
      ["Price that takes half the possible gain", chance(data["takeProfitBps"])],
    ]),
    tables: table<Rec>(
      "If the price moves",
      [
        { label: "Move", cell: (s) => text(s["move"])?.replace(/^-/, "−") ?? null },
        { label: "Price", numeric: true, cell: (s) => chance(s["priceBps"]) },
        { label: "Value", numeric: true, cell: (s) => dollars(s["valueUsdc"]) },
        { label: "Profit or loss", numeric: true, cell: (s) => profit(s["pnlUsdc"]) },
      ],
      rowsOf(data["scenarios"], (s) => s) ?? [],
    ),
    notes: ["Each contract pays $1 if it wins and nothing if it loses. Fees are not included."],
  });
};

/** The level itself, to the hundredth it is armed at: 7055 is 70.55%. */
const level = (v: unknown): string | null => {
  const n = bps(v);
  return n === null ? null : `${(n / 100).toFixed(n % 10 === 0 ? 1 : 2)}%`;
};

/** "YES reaches 70.0%" for each threshold an exit has. */
export const exitPairs = (c: Rec): FactCard["pairs"] =>
  pairs([
    ["Side held", str(c["side"])?.toUpperCase() ?? null],
    ["Takes profit when YES reaches", level(c["takeProfitBps"])],
    ["Stops out when YES falls to", level(c["stopBps"])],
  ]);

/** `mantua_arm_exit` → the rule that is now watched. */
export const armedExit: FactAdapter = (data, { names, args }) => {
  const rule = text(data["rule"]);
  if (data["status"] !== "armed" || rule === null) return null;
  return card("Exit armed", {
    facts: [rule],
    pairs: pairs([
      ["Market", marketName(names, args?.["marketId"])],
      ["Game", namedMarket(names, args?.["marketId"])?.game ?? null],
      ["Most it may move", dollars(args?.["capUsd"])],
    ]),
    notes: [
      "Mantua checks the price while the market is live and sells from the agent wallet when a level is crossed. The exit ends when the game is final.",
    ],
  });
};

/** `mantua_list_exits` → every exit and hedge, with its state. */
export const exitList: FactAdapter = (data, { names }) => {
  const rows = rowsOf(data["strategies"], (s) => {
    const c = rec(s["config"]);
    return c === null ? null : { s, c };
  });
  if (rows === null) return null;
  type Row = (typeof rows)[number];
  return card("Your exits", {
    facts: rows.length === 0 ? ["No exit is armed."] : [],
    tables: table<Row>(
      "Exits",
      [
        {
          label: "Market",
          cell: ({ s, c }) =>
            c["kind"] === "delta-hedge"
              ? `Hedge across ${String(arr(c["marketIds"]).length)} markets`
              : (marketName(names, s["marketId"] ?? c["marketId"]) ?? "One market"),
        },
        { label: "State", cell: ({ s }) => words(s["status"]) },
        { label: "Side held", cell: ({ c }) => str(c["side"])?.toUpperCase() ?? null },
        { label: "Take profit at", numeric: true, cell: ({ c }) => chance(c["takeProfitBps"]) },
        { label: "Stop at", numeric: true, cell: ({ c }) => chance(c["stopBps"]) },
        { label: "Target", numeric: true, cell: ({ c }) => dollars(c["targetNetUsd"]) },
        {
          label: "Most it may move",
          numeric: true,
          cell: ({ s }) => dollars(str(s["capUsd"]) === null ? s["capUsd"] : Number(s["capUsd"])),
        },
      ],
      rows,
    ),
    notes: rows.length === 0 ? [] : ["Levels are the price of YES."],
  });
};

// ── jobs ────────────────────────────────────────────────────────────────────

/** A job's number is what the reader asks for it by. */
const jobTitle = (data: Rec): string | null => {
  const id = str(data["jobId"]);
  return id !== null && /^\d{1,20}$/.test(id) ? `Job ${id}` : null;
};
const sent = (hash: unknown, url: unknown): Pick<FactCard, "tx"> => {
  const h = str(hash);
  return h === null ? {} : { tx: { hash: h, explorerUrl: str(url) } };
};

/** `create_job` → the new job and what comes next. */
export const jobCreated: FactAdapter = (data) => {
  const title = jobTitle(data);
  if (title === null) return null;
  return {
    ...card(`${title} created`, {
      facts: ["The provider sets the price next. After that you can fund it."],
      pairs: pairs([["Expires", easternTime(data["expiresAt"])]]),
    }),
    ...sent(data["txHash"], data["explorerUrl"]),
  };
};

/** `fund_job` → what was put in escrow. */
export const jobFunded: FactAdapter = (data) => {
  const title = jobTitle(data);
  const amount = text(data["amountUsdc"]);
  if (title === null || amount === null) return null;
  return {
    ...card(`${title} funded`, { pairs: [{ label: "Held for the job", value: `${amount} USDC` }] }),
    ...sent(data["fundTxHash"], data["explorerUrl"]),
  };
};

/** `settle_job` → the job is done. */
export const jobSettled: FactAdapter = (data) => {
  const title = jobTitle(data);
  if (title === null) return null;
  return {
    ...card(`${title} settled`, { facts: ["The job is complete and its payment is released."] }),
    ...sent(data["txHash"], data["explorerUrl"]),
  };
};

/** `get_job_status` → the job's state. */
export const jobStatus: FactAdapter = (data) => {
  const title = jobTitle(data);
  if (title === null || typeof data["exists"] !== "boolean") return null;
  if (!data["exists"]) return card(title, { facts: ["There is no job with this number."] });
  const budget = text(data["budgetUsdc"]);
  return card(title, {
    pairs: pairs([
      ["State", statusWords(data["status"])],
      ["Price", budget === null ? "Not set by the provider yet" : `${budget} USDC`],
    ]),
  });
};
