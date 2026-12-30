import type { Page } from "@playwright/test";
import {
  AGENT_FACTS,
  MARKETS,
  NAMED,
  PART_CARDS,
} from "../src/features/analyze/facts/agent-fixtures.ts";
import { NFL_FACTS } from "../src/features/analyze/facts/nfl-fixtures.ts";
import { ANALYSIS, read, sseBody, VENUES, type Frame } from "./fixtures-visualizations.ts";

/**
 * A Sports Agent reply whose results the model did not read: the server's
 * `display: "card"` on every one. Made up.
 */
const every: [string, unknown][] = [
  // Names the games and markets the later results carry by id.
  ["mantua_get_market", MARKETS],
  ...Object.entries(AGENT_FACTS).filter(([tool]) => tool !== "mantua_get_market"),
  ...Object.entries(NFL_FACTS),
  ["mantua_analyze_market", ANALYSIS],
  ["mantua_prediction_market_prices", VENUES],
  ["mantua_slate_intelligence", { status: "unknown_league", league: "xfl" }],
  ...Object.entries(PART_CARDS),
  // Claims to be fine and holds nothing a card can read.
  ["get_team_stats", { record: "7-3" }],
];
/** Fact cards in the reply: every fact fixture but the price history, which its chart
 *  draws, and the slate that found nothing. */
export const AGENT_FACT_CARDS = Object.keys(AGENT_FACTS).length + Object.keys(NFL_FACTS).length;

/** A result as the server sends one the model did not read. */
export const flag = (f: Frame): Frame =>
  f["type"] === "tool_result" ? { ...f, display: "card", named: NAMED } : f;

/** @param carded whether the server asks the page to show the results */
export const agentFrames = (carded: boolean): Frame[] => [
  { type: "session", sessionId: "s1" },
  ...every.flatMap(([tool, data], i) =>
    read(`c${String(i)}`, tool, data).map((f) => (carded ? flag(f) : f)),
  ),
  { type: "text", delta: "Each result is shown above." },
  { type: "done" },
];

export interface Sent {
  message: string;
  confirmPreviewId?: string;
}
/** Scripts the agent's stream; a "confirm" gets the closing turn. */
export async function scriptAgent(page: Page, frames: readonly Frame[]): Promise<Sent[]> {
  const sent: Sent[] = [];
  await page.route("**/api/agent/portfolio**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        address: "0x0eea000000000000000000000000000000009c03",
        balances: [],
        transactions: [],
        positions: [],
      }),
    }),
  );
  await page.route("**/api/agent/chat", async (route) => {
    const body = route.request().postDataJSON() as Sent;
    sent.push(body);
    const turn: readonly Frame[] =
      body.message === "confirm"
        ? [
            ...read("x1", "mantua_execute_combo", AGENT_FACTS.mantua_execute_combo).map(flag),
            { type: "done" },
          ]
        : frames;
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody([...turn]),
    });
  });
  return sent;
}
