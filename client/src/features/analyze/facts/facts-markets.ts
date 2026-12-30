/**
 * The Sports Agent's market reads as facts: the search, one game's markets,
 * one market's price, its history, volume and depth, a comparison that found
 * nothing, and a game without posts. A result that carries only a market's
 * id is named from an earlier result, and says so when none named it. Pure.
 */
import { arr, count, fraction, iso, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { card, pairs, rowsOf, table, type FactAdapter, type FactContext } from "./fact-card.ts";
import {
  chance,
  contracts,
  counted,
  dollars,
  easternTime,
  kickoff,
  score,
  sentence,
  signed,
  statusWords,
  text,
} from "./fact-words.ts";
import { marketName, namedMarket } from "./known-names.ts";

/** What a stored price is: the server's own names for where it came from. */
const SOURCE: Readonly<Partial<Record<string, string>>> = {
  pool: "Mantua market",
  consensus: "Market consensus",
  opening: "Opening price",
  fill: "Price of a trade",
};
const sourceOf = (v: unknown): string | null => SOURCE[str(v) ?? ""] ?? null;

const SIDE: readonly (string | undefined)[] = [
  "The home side to win",
  "The away side to win",
  "The draw",
];
/** The market a single-market read is about, as well as it can be named. */
const named = (data: Rec, ctx: FactContext): string | null =>
  marketName(ctx.names, data["marketId"] ?? ctx.args?.["marketId"]) ??
  SIDE[count(data["outcomeIndex"]) ?? -1] ??
  null;
/** That market's game with its start, when the server named it. */
const gameOf = (data: Rec, ctx: FactContext): readonly [string, string | null] => [
  "Game",
  namedMarket(ctx.names, data["marketId"] ?? ctx.args?.["marketId"])?.game ?? null,
];
const titled = (what: string, data: Rec, ctx: FactContext): string => {
  const market = named(data, ctx);
  return market === null ? what : `${what}: ${market}`;
};

// ── the search ──────────────────────────────────────────────────────────────

const started = (v: unknown): boolean => v !== "upcoming" && v !== "scheduled";

/** `mantua_search_markets` → the games found, with what each price is. */
export const marketSearch: FactAdapter = (data) => {
  const rows = rowsOf(data["rows"], (r) =>
    text(r["homeTeam"]) === null || text(r["awayTeam"]) === null ? null : r,
  );
  if (rows === null) return null;
  // A finished game's stored price says nothing about who wins.
  const price = (key: string) => (r: Rec) => (r["status"] === "final" ? null : chance(r[key]));
  const copied = rows.find((r) => r["delayed"] === true);
  const at = easternTime(copied?.["dataAsOf"]);
  return card("Markets", {
    facts: rows.length === 0 ? ["No game matches that search."] : [],
    tables: table<Rec>(
      "Games",
      [
        { label: "Away", cell: (r) => text(r["awayTeam"]) },
        { label: "Home", cell: (r) => text(r["homeTeam"]) },
        { label: "League", cell: (r) => text(r["league"])?.toUpperCase() ?? null },
        {
          label: "Start (Eastern)",
          cell: (r) => easternTime(r["startsAt"])?.replace(/ ET$/, "") ?? null,
        },
        {
          label: "Status",
          cell: (r) => (r["status"] === "live" ? "In play" : statusWords(r["status"])),
        },
        {
          label: "Score (away–home)",
          numeric: true,
          cell: (r) => (started(r["status"]) ? score(r["awayScore"], r["homeScore"]) : null),
        },
        { label: "Away wins", numeric: true, cell: price("awayWinProbabilityBps") },
        { label: "Draw", numeric: true, cell: price("drawProbabilityBps") },
        { label: "Home wins", numeric: true, cell: price("homeWinProbabilityBps") },
        {
          label: "Price is",
          cell: (r) =>
            price("homeWinProbabilityBps")(r) === null
              ? null
              : r["liveOdds"] === true
                ? "Mantua market price"
                : "Opening line",
        },
      ],
      rows,
      { more: Math.max(0, (count(data["total"]) ?? 0) - rows.length) },
    ),
    notes: [
      copied === undefined
        ? null
        : `Some of these games come from a delayed copy${at === null ? "" : `, as of ${at}`}.`,
    ],
  });
};

// ── one game's markets ──────────────────────────────────────────────────────

/** `mantua_get_market` → the game and every market on it. */
export const marketOverview: FactAdapter = (data) => {
  const g = rec(data["game"]);
  const home = text(g?.["homeTeam"]);
  const away = text(g?.["awayTeam"]);
  const rows = rowsOf(data["markets"], (m) => {
    // The server labels a Draw market with a team, so the side is read from its index.
    const label = m["outcomeIndex"] === 2 ? "Draw" : text(m["outcomeLabel"]);
    return label === null ? null : { label, m, price: rec(m["price"]) };
  });
  if (g === null || home === null || away === null || rows === null) return null;
  const live = g["status"] === "final" || g["status"] === "in_progress";
  type Row = (typeof rows)[number];
  return card(`Markets: ${away} at ${home}`, {
    facts: rows.length === 0 ? ["Mantua has no market on this game yet."] : [],
    pairs: pairs([
      ["Start", kickoff(g["kickoffEastern"]) ?? easternTime(g["startsAt"])],
      ["Status", statusWords(g["status"])],
      ["Score (away–home)", live ? score(g["awayScore"], g["homeScore"]) : null],
    ]),
    tables: table<Row>(
      "Mantua markets",
      [
        { label: "Market", cell: (r) => r.label },
        { label: "State", cell: (r) => statusWords(r.m["state"])?.toLowerCase() ?? null },
        {
          label: "Price",
          numeric: true,
          cell: (r) => chance(r.price?.["impliedProbabilityBps"]),
          always: true,
        },
        { label: "Price is", cell: (r) => sourceOf(r.price?.["source"]) },
        { label: "Price time", cell: (r) => easternTime(r.price?.["capturedAt"]) },
        {
          label: "Opening price",
          numeric: true,
          cell: (r) => openingPrice(r.m["openingProbability"]),
        },
        { label: "Liquidity", numeric: true, cell: (r) => dollars(r.m["liquidityUsdc"]) },
        { label: "Traded in 24 hours", numeric: true, cell: (r) => dollars(r.m["volume24hUsdc"]) },
        {
          label: "Trades",
          numeric: true,
          cell: (r) => count(r.m["trades24h"])?.toString() ?? null,
        },
      ],
      rows,
    ),
    notes: [
      rows.some((r) => r.price === null) ? "A dash means nothing is recorded yet." : null,
      rows.length > 0 ? "Volume counts trades made in Mantua." : null,
    ],
  });
};

const openingPrice = (v: unknown): string | null => {
  const p = fraction(v);
  return p === null ? null : chance(p * 10_000);
};

// ── one market ──────────────────────────────────────────────────────────────

/** `get_market_price` → the last recorded price, or that there is none yet. */
export const marketPrice: FactAdapter = (data, ctx) => {
  if (data["status"] === "not_found")
    return card("Market price", { facts: ["Mantua found no such market."] });
  if (data["status"] === "unavailable") {
    const m = rec(data["market"]) ?? {};
    return card(titled("Market price", m, ctx), {
      facts: ["No price is recorded for this market yet."],
      pairs: pairs([
        gameOf(m, ctx),
        ["State", statusWords(m["state"])],
        ["Opening price", openingPrice(m["openingProbability"])],
      ]),
    });
  }
  const price = chance(data["impliedProbabilityBps"]);
  if (price === null) return null;
  return card(titled("Market price", data, ctx), {
    pairs: pairs([
      gameOf(data, ctx),
      ["Price", price],
      ["Price is", sourceOf(data["source"])],
      ["Recorded", easternTime(data["capturedAt"])],
      ["State", statusWords(data["state"])],
    ]),
  });
};

/** `get_market_history` → the recorded prices, where no chart draws them. */
export const priceHistory: FactAdapter = (data, ctx) => {
  if (ctx.charted) return "covered";
  const points = rowsOf(data["points"], (p) =>
    iso(p["capturedAt"]) === null || fraction(p["impliedProbability"]) === null ? null : p,
  );
  if (points === null) return null;
  const change = num(data["changeOverWindow"]);
  return card(titled("Price history", data, ctx), {
    facts: points.length === 0 ? ["No price is recorded for this market yet."] : [],
    pairs: pairs([
      gameOf(data, ctx),
      ["Change over these prices", change === null ? null : `${signed(change * 100, 1)} points`],
    ]),
    tables: table<Rec>(
      "Recorded prices, latest first",
      [
        { label: "Time", cell: (p) => easternTime(p["capturedAt"]) },
        { label: "Price", numeric: true, cell: (p) => openingPrice(p["impliedProbability"]) },
        { label: "Price is", cell: (p) => sourceOf(p["source"]) },
      ],
      [...points].reverse(),
    ),
  });
};

/** `get_market_volume` → what was traded in the window. */
export const marketVolume: FactAdapter = (data, ctx) => {
  const hours = num(data["windowHours"]);
  const trades = count(data["trades"]);
  const total = dollars(data["totalVolumeUsdc"]);
  if (hours === null || trades === null || total === null) return null;
  const side = (n: unknown, volume: unknown): string | null => {
    const made = count(n);
    const worth = dollars(volume);
    return made === null || worth === null ? null : `${counted(made, "trade")}, ${worth}`;
  };
  return card(titled("Volume", data, ctx), {
    facts:
      trades === 0
        ? ["No trade is recorded in this time. A trade made just now can take a moment to appear."]
        : [],
    pairs: pairs([
      gameOf(data, ctx),
      ["Time covered", `Last ${counted(hours, "hour")}`],
      ["Traded", total],
      ["Trades", String(trades)],
      ["Bought", side(data["buys"], data["buyVolumeUsdc"])],
      ["Sold", side(data["sells"], data["sellVolumeUsdc"])],
      ["Contracts traded", contracts(data["tokensTraded"])],
    ]),
    notes: ["Volume counts trades made in Mantua."],
  });
};

/** `get_market_liquidity` → the depth recorded, or why there is none. */
export const marketDepth: FactAdapter = (data, ctx) => {
  if (typeof data["poolDeployed"] !== "boolean") return null;
  const depth = dollars(data["liquidityUsdc"]);
  return card(titled("Liquidity", data, ctx), {
    facts:
      depth !== null
        ? []
        : [
            data["poolDeployed"]
              ? "No liquidity figure is recorded for this market yet."
              : "This market is not open for trading yet, so it has no liquidity.",
          ],
    pairs: pairs([
      gameOf(data, ctx),
      ["Liquidity", depth],
      ["Recorded", easternTime(data["asOf"])],
      ["State", statusWords(data["state"])],
    ]),
  });
};

// ── reads that found nothing ────────────────────────────────────────────────

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The teams the comparison was asked for and has no row on. */
export function missingTeams(data: Rec): string[] {
  const found = arr(data["rows"]).map((raw) => {
    const r = rec(raw);
    return plain(`${text(r?.["team"]) ?? ""} ${text(r?.["game"]) ?? ""}`);
  });
  return arr(data["requestedTeams"]).flatMap((t) => {
    const name = text(t);
    return name === null || found.some((f) => f.includes(plain(name))) ? [] : [name];
  });
}

/** `mantua_compare_markets` with no rows → what was looked for. */
export const comparedMarkets: FactAdapter = (data) => {
  if (!Array.isArray(data["rows"]) || data["rows"].length > 0) return null;
  const hours = count(data["windowHours"]);
  const teams = missingTeams(data);
  return card("Markets compared", {
    facts: [
      `No game${teams.length > 0 ? ` for ${teams.join(", ")}` : ""} was found${hours === null ? "" : ` in the next ${counted(hours, "hour")}`}, so there is nothing to compare.`,
    ],
    pairs: pairs([
      ["League", text(data["league"])?.toUpperCase() ?? null],
      ["Budget", dollars(data["budgetUsdc"])],
    ]),
  });
};

/** Why a source has no posts, in a reader's words; null when it simply answered. */
export function sourceSilence(name: string, v: unknown): string | null {
  const source = rec(v);
  switch (source?.["status"]) {
    case "not_connected":
      return `${name} is not connected.`;
    case "failed":
      return `${name} did not answer.`;
    case "ok":
      return arr(source["posts"]).length === 0
        ? (sentence(source["note"]) ?? `No posts were found on ${name}.`)
        : null;
    default:
      return null;
  }
}

/** `mantua_social_posts` without a post to show → why, for each source. */
export const socialPosts: FactAdapter = (data) => {
  const matchup = text(data["matchup"]);
  if (matchup === null) return null;
  const said = [sourceSilence("X", data["x"]), sourceSilence("Reddit", data["reddit"])];
  const facts = said.filter((s): s is string => s !== null);
  return card(`Posts on X and Reddit: ${matchup}`, {
    facts: facts.length > 0 ? facts : ["There is no post that can be shown."],
    pairs: pairs([
      ["Start", kickoff(data["kickoffEastern"])],
      ["Posts read up to", easternTime(data["cutoff"])],
    ]),
  });
};
