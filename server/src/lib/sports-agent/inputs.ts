/**
 * What the Sports Agent's model writes into a call, and what the tool is run
 * with. A game's or market's id comes from a source the model may not read,
 * so on the shared loop the model names a team, as the user did, and the
 * server finds the game. The tools themselves are unchanged.
 *
 * An action the user confirmed is run with exactly what they were shown: the
 * arguments come from the saved preview, never from the model.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Confirmation } from "../agent/confirmation-store.ts";
import { comboExecutionArgs } from "../combos/combo-agent-tools.ts";
import type { PaperSide } from "../paper/paper-side.ts";
import { nameFits } from "../schedule/team-game.ts";
import type { MarketPositionRow } from "../sports/market-positions.ts";
import { KNOWN_TEAM_NAMES, nflTeamsNamed } from "../sports/nfl-team-words.ts";

type Args = Record<string, unknown>;
type Json = Record<string, unknown>;

/** The server could not tell which game, market or position is meant. Its text is for the user. */
export class NotResolved extends Error {}

export interface Lookups {
  /** A team's live or next game, and the side the team is on. */
  side(team: string, league: string | undefined, draw: boolean): Promise<PaperSide>;
  /** The two teams of a game. */
  teams(providerEventId: string): Promise<readonly string[]>;
  /** The markets of a game: their ids and the YES price the pool gives. */
  markets(
    providerEventId: string,
  ): Promise<{ marketId: string; outcomeIndex: number; priceBps: number | null }[]>;
  /** What the agent wallet holds. */
  held(): Promise<readonly MarketPositionRow[]>;
}

const ID_KEYS = ["providerEventId", "marketId", "outcomeIndex", "confirmationId"] as const;
const LEAGUES =
  "nfl nba wnba mlb nhl ncaaf ncaam ncaaw mls epl laliga bundesliga seriea ligue1 ligamx ucl uel".split(
    " ",
  );
const TEAM: Json = {
  type: "string",
  description:
    "ONE team, named as the user named it. The server finds its live or next game and side. Never a team the user did not name.",
};
const OPPONENT: Json = {
  type: "string",
  description:
    "The other team, whenever the user named it: the server then refuses if that is not the game it found. Only the live or next game can be used; for another date, say so.",
};
const LEAGUE: Json = {
  type: "string",
  enum: LEAGUES,
  description: "The team's league. Give it whenever the team is not in the NFL.",
};
const DRAW: Json = {
  type: "boolean",
  description: "True only for the Draw of that team's soccer game.",
};
const GAME: Json = { team: TEAM, opponent: OPPONENT, league: LEAGUE, draw: DRAW };
const HELD: Json = {
  ...GAME,
  team: { ...TEAM, description: "The team whose position is meant, as the user named it." },
};
const AMOUNT: Json = { type: "string" };
const CONFIRMATION: Json = {
  type: "string",
  description:
    "The confirmation id in this turn's context. The server then uses exactly what the user confirmed, so give nothing else.",
};
const LEG: Json = { type: "object", properties: GAME, required: ["team"] };

/** Tools whose inputs name a game or market: how the model is asked for it. */
const RENAMED: Readonly<
  Partial<Record<string, { description: string; properties: Json; required: string[] }>>
> = {
  mantua_search_markets: {
    description:
      "Finds games to analyze or trade in every league Mantua covers, by team name, league and status: matchup, start, score, and each side's chance as Mantua's market prices it. For NFL analysis prefer nfl_week, whose result you are given.",
    properties: {
      query: { type: "string", description: "A team, as the user named it. Omit for all games." },
      league: { type: "string", enum: LEAGUES },
      status: { type: "string", enum: ["live", "upcoming", "final", "any"] },
      limit: { type: "number", description: "1-40." },
    },
    required: [],
  },
  get_sports_slate: {
    description:
      "A league's games: matchup, start, live or final status, score, and the chance Mantua's market gives. Read-only.",
    properties: { league: { type: "string", enum: LEAGUES, description: "Defaults to nfl." } },
    required: [],
  },
  get_game: {
    description:
      "One game by team name, in any league: status, start, score, opponent and its markets. With no date: the live game, else the next, else the last.",
    properties: {
      team: TEAM,
      league: { type: "string", enum: LEAGUES },
      date: { type: "string", description: "YYYY-MM-DD, to search around." },
      windowDays: { type: "number", description: "1-14 days either side of the date." },
    },
    required: ["team"],
  },
  mantua_get_market: {
    description:
      "Everything about one game's markets in one call: status, start, and per market its price, depth and volume.",
    properties: { team: TEAM, league: LEAGUE },
    required: ["team"],
  },
  mantua_get_position: {
    description:
      "What the agent wallet holds in the markets of one team, or in every market when no team is given: tokens, value, profit or loss, entry price.",
    properties: HELD,
    required: [],
  },
  mantua_analyze_market: {
    description:
      "The full analysis of one game and side: estimate, market price, evidence, weather, risks and suggested action. Outside the NFL: the price, the sportsbook line and stored facts, with no Mantua model.",
    properties: GAME,
    required: ["team"],
  },
  mantua_research_further: {
    description:
      "'Research further' and 'Audit forecast': runs every read Mantua has on one NFL game and says which questions stay open.",
    properties: { team: TEAM },
    required: ["team"],
  },
  mantua_simulate_trade: {
    description:
      "MANDATORY check before a real trade. The page shows the user the full simulation (whether it can be placed and why not, tokens, price impact, fee, limits) with a Confirm button. Buy: USDC to spend. Sell: YES tokens of a position held.",
    properties: {
      ...GAME,
      direction: { type: "string", enum: ["buy", "sell"] },
      amount: { ...AMOUNT, description: "Buy: USDC to spend. Sell: YES tokens to sell." },
      all: { type: "boolean", description: "Sell only: true sells the whole position." },
    },
    required: ["team", "direction"],
  },
  mantua_execute_trade: {
    description: "Place the BUY the user confirmed.",
    properties: { confirmationId: CONFIRMATION, ...GAME, amount: AMOUNT },
    required: [],
  },
  mantua_sell_position: {
    description: "Place the SELL the user confirmed.",
    properties: { confirmationId: CONFIRMATION, ...HELD, amount: AMOUNT },
    required: [],
  },
  mantua_paper_trade: {
    description:
      "Record a SIMULATED buy or sell in the user's paper portfolio: no real money, no confirmation needed. The user chooses the team. The page shows the fill, or why it was refused.",
    properties: {
      ...GAME,
      direction: { type: "string", enum: ["buy", "sell"] },
      amount: {
        ...AMOUNT,
        description: "Virtual USDC to spend (buy) or contracts to sell.",
      },
      thesis: {
        type: "string",
        description:
          "Why, in one to three sentences: the user's own reason, or that they asked to track this side.",
      },
      probabilityBps: {
        type: "number",
        description: "Only a probability the user stated, in bps (65% is 6500). Never your own.",
      },
    },
    required: ["team", "direction", "amount", "thesis"],
  },
  get_live_game_state: {
    description: "The live state of a team's game: score, period, clock, possession.",
    properties: { team: TEAM, league: LEAGUE },
    required: ["team"],
  },
  get_play_by_play: {
    description: "The plays of a team's game: every play, drives and quarter summaries.",
    properties: {
      team: TEAM,
      league: LEAGUE,
      period: { type: "number", description: "One quarter: 1-4, 5 and up for overtime." },
      limit: { type: "number", description: "1-100." },
    },
    required: ["team"],
  },
  ...Object.fromEntries(
    (
      [
        ["get_market_price", "The latest price of a team's market."],
        ["get_market_history", "How the price of a team's market has moved."],
        ["get_market_volume", "How much was traded in a team's market."],
        ["get_market_liquidity", "The depth of a team's market."],
      ] as const
    ).map(([name, description]) => [name, { description, properties: GAME, required: ["team"] }]),
  ),
  mantua_simulate_basket: {
    description:
      "Order preview for a BASKET: several independent buys the user approves once, each its own position. The page shows it with an Approve button.",
    properties: {
      legs: {
        type: "array",
        items: {
          type: "object",
          properties: { ...GAME, amount: { type: "number", description: "USDC for this leg." } },
          required: ["team", "amount"],
        },
      },
      budgetUsdc: { type: "number", description: "The budget the user stated, in USDC." },
    },
    required: ["legs"],
  },
  mantua_execute_basket: {
    description: "Place the basket the user approved.",
    properties: { confirmationId: CONFIRMATION },
    required: ["confirmationId"],
  },
  mantua_build_combo: {
    description:
      "Build a combo: several legs that must ALL win, one stake, one payout. With legs, quotes those teams; without, Mantua proposes them. The page shows legs, odds, payout and fee with a Confirm button.",
    properties: {
      stakeUsd: { type: "number", description: "USDC to stake. Optional when proposing." },
      legs: { type: "array", items: LEG, description: "2 to 8 teams the user named." },
    },
    required: [],
  },
  mantua_execute_combo: {
    description: "Place the combo the user confirmed.",
    properties: { confirmationId: CONFIRMATION },
    required: ["confirmationId"],
  },
  mantua_arm_exit: {
    description: "Arm the take-profit or stop the user confirmed.",
    properties: { confirmationId: CONFIRMATION },
    required: ["confirmationId"],
  },
  mantua_preview_action: {
    description:
      "Preview any other action that moves money, before the user confirms it: send {to, token, amount}, create_job, fund_job, settle_job (their own arguments), or mantua_arm_exit {team, league?, takeProfitPct?, stopPct?, capUsd?} on a position held (percent of 100: 70 closes when the team's price reaches 70 cents).",
    properties: {
      tool: {
        type: "string",
        enum: ["send", "create_job", "fund_job", "settle_job", "mantua_arm_exit"],
      },
      args: { type: "object" },
    },
    required: ["tool", "args"],
  },
  mantua_size_position: {
    description:
      "Size a position around the most the user is willing to lose: contracts, maximum loss and profit, a take-profit level. Give the team and the server reads its price, or a price in cents the user stated.",
    properties: {
      riskUsdc: { type: "number", description: "The most the user is willing to lose, in USDC." },
      ...GAME,
      priceCents: { type: "number", description: "Only a price the user stated, in cents." },
    },
    required: ["riskUsdc"],
  },
};

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Json;
}

/** @returns a tool as the shared loop offers it: no id is asked for, and none is taught */
export function specOf(tool: Anthropic.Tool): ToolSpec {
  const own = RENAMED[tool.name];
  if (own !== undefined)
    return {
      name: tool.name,
      description: own.description,
      inputSchema: {
        type: "object",
        properties: own.properties,
        required: own.required,
        additionalProperties: false,
      },
    };
  return {
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: tool.input_schema,
  };
}

const target = z.object({
  team: z.string().trim().min(2).max(60),
  opponent: z.string().trim().min(2).max(60).optional(),
  league: z.enum(LEAGUES).optional(),
  draw: z.boolean().optional(),
});

/** Whether a stored name ("Bears", "Chicago Bears") is the team the user named. */
function isTeam(stored: string, named: string): boolean {
  const codes = nflTeamsNamed(named);
  const names = KNOWN_TEAM_NAMES.filter((n) => nflTeamsNamed(n).some((c) => codes.includes(c)));
  return (
    [named, ...names].some((n) => nameFits(stored, n)) ||
    // Stored by its nickname alone: "Lions" for "Detroit".
    nflTeamsNamed(stored).some((c) => codes.length === 1 && codes.includes(c))
  );
}

async function sideOf(raw: unknown, find: Lookups) {
  const parsed = target.safeParse(raw);
  if (!parsed.success) throw new NotResolved("Name one team, so the game can be found.");
  const { team, league, draw, opponent } = parsed.data;
  const found = await find.side(team, league, draw === true);
  if (!found.ok) throw new NotResolved(found.reason);
  if (opponent !== undefined) {
    const teams = await find.teams(found.providerEventId);
    if (!teams.some((t) => isTeam(t, opponent)))
      throw new NotResolved(
        `The live or next game of ${team} is not against ${opponent}, and no other game can be used here.`,
      );
  }
  return { providerEventId: found.providerEventId, outcomeIndex: found.outcomeIndex };
}

/** Whether a position's label ("Bears to beat Jaguars", "Draw, A v B") is of the team named. */
function labelIs(label: string, team: string, draw: boolean): boolean {
  const side = label.split(" to beat ")[0] ?? label;
  return isTeam(side, team) && /^draw,/i.test(label) === draw;
}

/** The positions held on the team named, in markets that can still be traded or not. */
async function allHeldOn(raw: unknown, find: Lookups): Promise<MarketPositionRow[]> {
  const parsed = target.safeParse(raw);
  if (!parsed.success) throw new NotResolved("Name the team whose position is meant.");
  const { team, league, draw, opponent } = parsed.data;
  return (await find.held()).filter(
    (r) =>
      labelIs(r.label, team, draw === true) &&
      (opponent === undefined || isTeam(r.label.split(" to beat ")[1] ?? r.label, opponent)) &&
      (league === undefined || r.league === null || r.league === league),
  );
}

/** The one position on the team that can still be traded, or null when there is none. */
async function heldOn(raw: unknown, find: Lookups): Promise<MarketPositionRow | null> {
  const all = await allHeldOn(raw, find);
  // A finished game's tokens stay in the wallet: they are not what "sell" means.
  const rows = all.filter((r) => r.state === "OPEN");
  if (rows.length === 0 && all.length > 0)
    throw new NotResolved(
      "The market of that position is closed, so it cannot be traded. The Portfolio page shows it.",
    );
  // Newest first (market-positions.ts): two games of one team are not one position.
  if (rows.length > 1)
    throw new NotResolved(
      `There is more than one position on ${String((raw as Args)["team"])}. Name the opponent, or close it from the Portfolio page, where each one is listed.`,
    );
  return rows[0] ?? null;
}

const decimal = (raw: string): string => (Number(raw) / 1e6).toFixed(6).replace(/\.?0+$/, "");

async function tradeArgs(raw: Args, sell: boolean, find: Lookups): Promise<Args> {
  const all = raw["all"] === true;
  const position = sell ? await heldOn(raw, find) : null;
  if (all && position === null)
    throw new NotResolved("No position on that team was found to sell.");
  if (position?.side === "no")
    throw new NotResolved(
      "That position is against the team, not on it. Close it from the Portfolio page.",
    );
  const side =
    position?.providerEventId != null
      ? { providerEventId: position.providerEventId, outcomeIndex: position.outcomeIndex }
      : await sideOf(raw, find);
  return {
    ...side,
    amount: all && position !== null ? decimal(position.balance) : raw["amount"],
  };
}

async function marketOf(raw: unknown, find: Lookups) {
  const side = await sideOf(raw, find);
  const market = (await find.markets(side.providerEventId)).find(
    (m) => m.outcomeIndex === side.outcomeIndex,
  );
  if (market === undefined) throw new NotResolved("This game has no Mantua market yet.");
  return market;
}

/** What an exit rule may move when none is given (`sports/agent-exits.ts`). */
const EXIT_CAP_USD = 1_000;

const pctBps = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : undefined;

/** The exit rule for the position held on the team named. */
async function exitArgs(raw: Args, find: Lookups): Promise<Args> {
  const p = await heldOn(raw, find);
  if (p === null) throw new NotResolved("No position on that team was found to manage.");
  const take = pctBps(raw["takeProfitPct"]);
  const stop = pctBps(raw["stopPct"]);
  if (take === undefined && stop === undefined)
    throw new NotResolved("Say the price to take profit at, the price to stop at, or both.");
  if ([take, stop].some((v) => v !== undefined && (v < 1 || v > 9_999)))
    throw new NotResolved("A price to close at has to be above 0% and below 100%.");
  if (take !== undefined && stop !== undefined && stop >= take)
    throw new NotResolved("The price to stop at has to be below the price to take profit at.");
  return {
    marketId: p.marketId,
    side: p.side,
    ...(take === undefined ? {} : { takeProfitBps: take }),
    ...(stop === undefined ? {} : { stopBps: stop }),
    // Stated even when the user did not: they confirm how much it may move.
    capUsd: typeof raw["capUsd"] === "number" ? raw["capUsd"] : EXIT_CAP_USD,
  };
}

/** No other tool needs an id, and one the model wrote is not one it was given. */
function withoutIds(raw: Args): Args {
  const rest = { ...raw };
  for (const k of ID_KEYS) Reflect.deleteProperty(rest, k);
  return rest;
}

/** The previewed action's own fields, in the form its tool takes them. */
function plainArgs(raw: Args): Args {
  const { reason, ...rest } = withoutIds(raw);
  for (const k of ["amount", "amountUsdc", "jobId"])
    if (typeof rest[k] === "number") rest[k] = String(rest[k]);
  // A job's reason is a hash. Words would make the tool refuse what the user confirmed.
  const hash = typeof reason === "string" && /^0x[0-9a-f]{64}$/i.test(reason);
  return hash ? { ...rest, reason } : rest;
}

const legsOf = (raw: Args): Args[] =>
  Array.isArray(raw["legs"])
    ? raw["legs"].filter((l): l is Args => l !== null && typeof l === "object")
    : [];

/**
 * @param raw what the model wrote
 * @returns what the tool is run with
 * @throws NotResolved when the game, market or position cannot be told
 */
export async function toolArgs(name: string, raw: Args, find: Lookups): Promise<Args> {
  switch (name) {
    case "mantua_analyze_market":
    case "mantua_research_further":
      return sideOf(raw, find);
    case "mantua_get_market":
      return { providerEventId: (await sideOf(raw, find)).providerEventId };
    case "mantua_get_position": {
      if (raw["team"] === undefined) return {};
      const held = await allHeldOn(raw, find);
      const p = held.at(0);
      if (p === undefined) return { providerEventId: (await sideOf(raw, find)).providerEventId };
      // Several: the card lists every position, each with its game.
      return held.length > 1 ? {} : { marketId: p.marketId };
    }
    case "mantua_simulate_trade":
      return {
        ...(await tradeArgs(raw, raw["direction"] === "sell", find)),
        direction: raw["direction"],
      };
    // Only where the user's standing permission lets the agent trade unprompted.
    case "mantua_execute_trade":
      return tradeArgs(raw, false, find);
    case "mantua_sell_position":
      return tradeArgs(raw, true, find);
    case "mantua_paper_trade": {
      const { direction, amount, thesis, probabilityBps } = raw;
      return { ...(await sideOf(raw, find)), direction, amount, thesis, probabilityBps };
    }
    case "get_market_price":
    case "get_market_history":
    case "get_market_volume":
    case "get_market_liquidity":
      return { marketId: (await marketOf(raw, find)).marketId };
    case "mantua_size_position": {
      const stated = raw["priceCents"];
      if (typeof stated === "number")
        return { riskUsdc: raw["riskUsdc"], entryPriceBps: Math.round(stated * 100) };
      const { priceBps } = await marketOf(raw, find);
      if (priceBps === null) throw new NotResolved("This market has no price yet to size from.");
      return { riskUsdc: raw["riskUsdc"], entryPriceBps: priceBps };
    }
    case "mantua_simulate_basket":
    case "mantua_build_combo": {
      const legs = await Promise.all(
        legsOf(raw).map(async (l) => ({
          ...(await sideOf(l, find)),
          ...(name === "mantua_simulate_basket"
            ? {
                amount: l["amount"],
                label: l["draw"] === true ? `Draw (${String(l["team"])})` : String(l["team"]),
              }
            : {}),
        })),
      );
      return { ...withoutIds(raw), ...(legs.length === 0 ? { legs: undefined } : { legs }) };
    }
    case "mantua_preview_action": {
      const args = (raw["args"] ?? {}) as Args;
      return raw["tool"] === "mantua_arm_exit"
        ? { tool: raw["tool"], args: await exitArgs(args, find) }
        : { tool: raw["tool"], args: plainArgs(args) };
    }
    default:
      return withoutIds(raw);
  }
}

/** A tool call as an earlier turn of this session stored it. */
export interface StoredStep {
  tool: string;
  args: Args;
  data: Json;
}

/**
 * The arguments of the action the user confirmed, from what they were shown.
 * The execution gate hashes or compares them again, so a wrong one is refused.
 * @returns null when the preview cannot be found: nothing is run then
 */
export function confirmedArgs(
  confirmation: Confirmation,
  steps: readonly StoredStep[],
): Args | null {
  const { preview, confirmationId } = confirmation;
  if (preview.simulation !== null) {
    const { providerEventId, outcomeIndex, amountRaw } = preview.simulation;
    return { providerEventId, outcomeIndex, amount: decimal(amountRaw), confirmationId };
  }
  if (preview.combo)
    return {
      ...comboExecutionArgs(
        preview.combo.marketId,
        preview.combo.legs.map(({ providerEventId, outcomeIndex }) => ({
          providerEventId,
          outcomeIndex,
        })),
        Number(preview.combo.stakeRaw) / 1e6,
      ),
      confirmationId,
    };
  const shown = steps.findLast((s) => s.data["previewId"] === preview.previewId)?.data;
  const args = shown?.["executionArgs"] ?? shown?.["args"];
  return args !== null && typeof args === "object" ? { ...(args as Args), confirmationId } : null;
}
