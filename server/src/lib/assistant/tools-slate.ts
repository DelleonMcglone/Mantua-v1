/**
 * Task 032 — tools for the slate and its games: the games in the coming
 * days (Task 001 schedule), one game's contracts and prices (Task 012),
 * the whole slate's calls (Task 020) and a game's model-against-market
 * comparison (Task 009's stored slate, with its date, and the live Task
 * 001 consensus, labelled as a game's P(home)). Read-only.
 *
 * With the `MARKET_INTEL` switch on for operators, the comparison also
 * carries one row per venue (B1, `market-intel/game-rows.ts`). Every caller
 * is behind the operator key (`tools-slate.test.ts`).
 *
 * Known limits of those rows. Today every one is withheld and the loader is
 * not called; these matter once a source is cleared for the model provider:
 *  - the rows then hold venue data, and must be wrapped as untrusted text
 *    (`external` is false for this tool);
 *  - the loader has no overall time limit;
 *  - a loader failure is shown as a row's reason and is not logged.
 */

import { readFileSync } from "node:fs";
import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { capabilityOn } from "../capabilities.ts";
import { gameVenueRows, type GameVenueRow } from "../market-intel/game-rows.ts";
import { storedComparisonLoader } from "../market-intel/loader.ts";
import { getConsensus } from "../odds/read.ts";
import { recordActivity, type Activity } from "../ops-activity.ts";
import { assessSlate } from "../trade-quality/assess-read.ts";
import { getMarket } from "../venue-data/read.ts";
import { scheduleGames } from "../venue-data/store-mappings.ts";
import type { AssistantTool } from "./registry.ts";
import { iso, pick, pickList } from "./tools-util.ts";

const gameId = z
  .string()
  .regex(/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/)
  .describe("Canonical game id, e.g. 2026_12_NYJ_MIA");
const CALLS = ["Actionable", "Investigate", "Wait", "Pass"] as const;
type Lower = "actionable" | "investigate" | "wait" | "pass";
// prettier-ignore
const CALL_FIELDS = ["contractId", "gameId", "call", "summary", "reasons", "toCheck", "wait", "actionable"];
/** O4-1 (2026-11-24): the consensus is a game's P(home), not a contract's payout probability. */
const CONSENSUS_NOTE =
  "Sportsbook consensus P(home win) for the game, not a contract's payout probability: compare a contract's price with expected_value's payout probability.";
/**
 * Where this tool's result goes. A step run on the flow page (Task 033) goes
 * to the browser and stores only its summary and ids, but the tool cannot
 * tell that caller from chat, so every caller gets what the model may see.
 */
const MODEL_PROVIDER = "anthropic";
const SLATE_009 = new URL(
  "../../../../docs/benchmarks/slate-009-2026-w11/slate.json",
  import.meta.url,
);

export const listGames: AssistantTool<{ days: number }> = {
  name: "list_games",
  description:
    "The NFL games from five hours ago (in play) to `days` ahead: game id, home and away team, kickoff.",
  kind: "read",
  external: false,
  input: z.object({ days: z.number().int().min(1).max(14).default(7) }).strict(),
  run: async ({ days }, { db, now }) => {
    const games = await scheduleGames(db, {
      from: now - 5 * 3_600_000,
      to: now + days * 86_400_000,
    });
    return {
      asOf: iso(now),
      games: games.map((g) => ({
        gameId: g.gameId,
        home: g.homeTeamKey,
        away: g.awayTeamKey,
        kickoff: iso(g.kickoffMs),
      })),
    };
  },
};

export const gameMarket: AssistantTool<{ gameId: string }> = {
  name: "game_market",
  description:
    "A game's prediction-market contracts with their best bid and ask, last trade, status and staleness.",
  kind: "read",
  external: true,
  input: z.object({ gameId }).strict(),
  run: async ({ gameId: id }, { db, now }) => {
    const m = await getMarket(db, id, now);
    return {
      gameId: id,
      asOf: iso(now),
      contracts: m.contracts.map((c) => ({
        contractId: c.contract.contractId,
        outcome: c.contract.outcomeLabel,
        kind: c.contract.marketKind,
        mapped: pick(c.mapping, ["status", "outcome"]),
        top: pick(c.top, ["bestBid", "bestAsk", "mid", "spread"]),
        lastTrade: c.lastTrade ? { price: c.lastTrade.price, at: iso(c.lastTrade.venueTs) } : null,
        stale: c.stale,
        staleReasons: c.staleReasons,
      })),
    };
  },
};

export const slateOpportunities: AssistantTool<Record<string, never>> = {
  name: "slate_opportunities",
  description:
    "Every contract on this week's slate with Mantua's call (Actionable, Investigate, Wait, Pass), its reasons and, when actionable, size and net EV with its interval. Slow: call once per turn.",
  kind: "read",
  external: false,
  input: z.object({}).strict(),
  run: async (_i, { db, now }) => {
    const s = await assessSlate(db, now);
    return {
      asOf: iso(now),
      // each call by its name, so "0 Investigate" is a value of the result (correction 2026-11-24)
      counts: CALLS.map((call) => ({ call, contracts: s[call.toLowerCase() as Lower].length })),
      note: s.note,
      actionable: pickList(s.actionable, CALL_FIELDS),
      investigate: pickList(s.investigate, CALL_FIELDS),
      wait: pickList(s.wait, CALL_FIELDS),
      pass: pickList(s.pass, ["contractId", "gameId", "call", "reasons"], 5),
    };
  },
};

/**
 * Plan B1: the line on /ops/events (`ops-activity.ts`) for a game's venue rows, one per
 * conversation or decision. A caller that names neither (a test, a script) leaves none.
 */
export function comparisonLine(
  game: string,
  asker: { conversationId?: string | undefined; decisionId?: string | undefined },
  rows: readonly Pick<GameVenueRow, "restriction">[],
): Activity | null {
  const from = asker.decisionId
    ? `decision ${asker.decisionId}`
    : asker.conversationId
      ? `conversation ${asker.conversationId}`
      : null;
  if (!from || rows.length === 0) return null;
  const withheld = rows.every((r) => r.restriction === "restricted");
  return {
    about: "venue-comparison",
    key: `${from} ${game} ${withheld ? "withheld" : "read"}`,
    title: "Venue comparison of a game",
    happened: [
      `${from}, game ${game}: ${withheld ? "every venue row was restricted" : "venue rows were read"}`,
    ],
    affects: ["the comparison only: no order, limit or forecast"],
    mantuaDid: [
      withheld
        ? "withheld prices, sources and match verdicts"
        : "read the rows whose source is cleared and withheld any that is restricted",
    ],
  };
}

export const compareGame: AssistantTool<{ gameId: string }> = {
  name: "compare_game",
  description:
    "Task 009's comparison of Mantua's models with the market for a game (stored explanation, with its date), and the latest market consensus.",
  kind: "read",
  external: false,
  input: z.object({ gameId }).strict(),
  run: async ({ gameId: id }, { db, now, conversationId, decisionId }) => {
    const doc = JSON.parse(readFileSync(SLATE_009, "utf8")) as {
      asOf: string;
      week: number;
      lines: { gameId: string }[];
    };
    const line = doc.lines.find((l) => l.gameId === id) ?? null;
    const c = await getConsensus(db, id, new Date(now));
    const venues = capabilityOn("MARKET_INTEL", "operator")
      ? await gameVenueRows(id, MODEL_PROVIDER, storedComparisonLoader(db), now)
      : null;
    const activity = venues && comparisonLine(id, { conversationId, decisionId }, venues.venues);
    if (activity) waitUntil(recordActivity(db, activity, now));
    return {
      gameId: id,
      explanation: line
        ? {
            asOf: doc.asOf,
            week: doc.week,
            ...pick(line, ["market", "synthesisGap", "evidence", "largest", "above", "below"]),
          }
        : {
            note: `Task 009 has no stored explanation for this game (stored: week ${String(doc.week)}, as of ${doc.asOf})`,
          },
      consensus: c
        ? {
            homeProb: Number(c.homeProb),
            asOf: iso(c.asOf.getTime()),
            bookCount: c.bookCount,
            note: CONSENSUS_NOTE,
          }
        : null,
      ...venues,
    };
  },
};

export const SLATE_TOOLS = [listGames, gameMarket, slateOpportunities, compareGame] as const;
