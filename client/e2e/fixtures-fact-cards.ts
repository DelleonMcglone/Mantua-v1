import type { Locator, Page } from "@playwright/test";
import type { ResearchDossier, SlateResult } from "../src/features/agent/slate-card-core.ts";
import { FACTS } from "../src/features/analyze/facts/fact-fixtures.ts";
import { ANALYSIS, read, sseBody, VENUES, type Frame } from "./fixtures-visualizations.ts";

/**
 * A home-chat reply whose tool results the page must show in full: the
 * server's `display: "card"` on every result, for every tool. Made up.
 */
const GAME = "Dallas Cowboys @ Philadelphia Eagles";
const row = {
  providerEventId: "sr:match:401",
  matchup: GAME,
  kickoffUtc: "2026-12-13T21:25:00.000Z",
  phase: "pregame" as const,
  favorite: "Philadelphia Eagles",
  referenceBps: 6400,
  referenceSource: "book" as const,
  mantuaBps: 6800,
  gapPoints: 4,
  priority: "High" as const,
  assessment: "Research further" as const,
  confidence: "medium" as const,
  dataQuality: "complete" as const,
  mantuaMarketOpen: true,
};
const SLATE: SlateResult = {
  status: "ok",
  header: {
    title: "NFL slate",
    dateLabel: "Sunday, December 13",
    dataCheckedAt: "2026-12-10T02:00:00.000Z",
    dataAsOf: null,
    counts: { scheduled: 1, live: 0, completed: 0, postponed: 0 },
    mantuaMarketsOpen: 1,
  },
  bottomLine: "One game to look at.",
  overview: [row],
  topMatchups: [
    {
      ...row,
      label: "Widest gap",
      marketLine: "Sportsbook line: Eagles 64.0%",
      mantuaLine: "Mantua: Eagles 68.0%",
      whyDisagree: [],
      whatToVerify: "The starting quarterbacks.",
      nextAction: "Check the injury report.",
    },
  ],
  otherGames: [],
  live: [],
  completed: [],
  takeaway: { focus: "One game.", couldChange: "Injuries.", nextStep: "Read the reports." },
  notes: [],
  followUps: [
    "Which injuries could materially change these forecasts?",
    "Which matchups are worth testing with paper trading?",
  ],
};
const DOSSIER: ResearchDossier = {
  status: "ok",
  providerEventId: "sr:match:401",
  matchup: GAME,
  team: "Philadelphia Eagles",
  opponent: "Dallas Cowboys",
  assessment: "Monitor",
  gapPoints: 4,
  questions: [],
  brief: ANALYSIS.brief,
  notes: [],
};

export const CLOSING = "Each result is shown above.";
const every: [string, unknown][] = [
  ["mantua_analyze_market", ANALYSIS],
  ["mantua_slate_intelligence", SLATE],
  ["mantua_prediction_market_prices", VENUES],
  ["mantua_research_further", DOSSIER],
  ...Object.entries(FACTS),
  ["get_recent_games", { status: "ambiguous", didYouMean: [{ name: "Harbor Gulls" }] }],
  ["get_team_stats", { record: "7-3" }],
];

/** @param carded whether the server asks the page to show the results */
export const frames = (carded: boolean): Frame[] => [
  ...every.flatMap(([tool, data], i) =>
    read(`c${String(i)}`, tool, data).map((f) =>
      carded && f["type"] === "tool_result" ? { ...f, display: "card" } : f,
    ),
  ),
  { type: "text", delta: CLOSING },
  { type: "done" },
];

/** Scripts the chat, and keeps each question it is asked. */
export async function mockChat(page: Page, reply: readonly Frame[]): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/api/analyze/chat", async (route) => {
    asked.push((route.request().postDataJSON() as { message: string }).message);
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody(reply),
    });
  });
  return asked;
}

/** How far the page itself scrolls sideways, px. */
export const pageOverflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

export const factCard = (page: Page, name: string | RegExp): Locator =>
  page.getByRole("region", { name });
export const CARD_COUNT = Object.keys(FACTS).length + 1;
