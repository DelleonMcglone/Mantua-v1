import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";
import { VENUES, sseBody } from "./fixtures-visualizations.ts";

/**
 * Task 117 — a malformed tool result never takes the agent panel down: a
 * result missing a part its card needs is one quiet line, a result that is
 * not "ok" draws nothing, a render error the check could not foresee is
 * caught around that one card, a pending trade is not shown as a fill, and
 * the cards before and after still draw.
 * The agent stream is scripted.
 */
const read = (id: string, tool: string, data: unknown) => [
  { type: "tool_start", id, tool, args: {} },
  { type: "tool_result", id, tool, ok: true, data },
];
const { venues: _venues, ...noVenues } = VENUES;

/** A slate that passes the shape check (nothing reads into `otherGames` there) but
 *  holds a null game: a render error the check does not foresee. */
const slateWithNullGame = {
  status: "ok",
  header: {
    title: "NFL Slate Intelligence",
    dateLabel: "Thu, Dec 10",
    dataCheckedAt: "2026-12-10T02:00:00.000Z",
    dataAsOf: null,
    counts: { scheduled: 1, live: 0, completed: 0, postponed: 0 },
    mantuaMarketsOpen: 0,
  },
  bottomLine: "One game.",
  overview: [],
  topMatchups: [
    {
      providerEventId: "401",
      matchup: "Dallas Cowboys at Philadelphia Eagles",
      label: "Team-strength disagreement",
      assessment: "Research further",
      priority: "High",
      marketLine: "Eagles 64.0%",
      mantuaLine: "Eagles 68.0%",
      whyDisagree: [],
      whatToVerify: "The quarterbacks.",
      nextAction: "Research further.",
    },
  ],
  otherGames: [null],
  live: [],
  completed: [],
  takeaway: { focus: "", couldChange: "", nextStep: "" },
  followUps: [],
  notes: [],
};

const frames = [
  { type: "session", sessionId: "s1" },
  { type: "text", delta: "Reading the venues. " },
  // The result that crashed the panel: "ok", but no `venues` list.
  ...read("b1", "mantua_prediction_market_prices", noVenues),
  // Not ok: nothing to draw, nothing to apologise for.
  ...read("b2", "mantua_slate_intelligence", { status: "unknown_league", league: "xfl" }),
  // Passes the check, throws in the card: the boundary's to catch.
  ...read("b3", "mantua_slate_intelligence", slateWithNullGame),
  // A complete result after the bad ones still draws its card.
  ...read("b4", "mantua_prediction_market_prices", VENUES),
  // Submitted, receipt timed out: never a green "Bought" receipt.
  ...read("b5", "mantua_execute_trade", { status: "pending", txHash: null, explorer: null }),
  { type: "text", delta: "Polymarket has the Eagles at 65.5%." },
  { type: "done" },
];

test("bad tool results are contained to their own card", async ({ page }) => {
  await mockApi(page, { termsAccepted: true });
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
  await page.route("**/api/agent/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(frames) }),
  );
  await launchApp(page);
  await signIn(page);
  await page.getByText("Create / Manage Sports Agent").first().click();
  await page.getByTestId("agent-starter-prompt").first().click();

  // The reply is whole: the prose before and after the bad results is there.
  await expect(page.getByText("Reading the venues.")).toBeVisible();
  await expect(page.getByText("Polymarket has the Eagles at 65.5%.")).toBeVisible();
  // The panel did not crash.
  await expect(page.getByText(/hit a problem/i)).toHaveCount(0);
  // One line for the incomplete result, one for the card that threw; none for the not-ok one.
  await expect(page.getByTestId("unreadable-result")).toHaveCount(2);
  await expect(page.getByTestId("unreadable-result").first()).toHaveText(
    "This result could not be displayed.",
  );
  // A pending trade says it is pending and claims no fill.
  await expect(page.getByTestId("trade-pending")).toContainText("Submitted, not confirmed yet");
  await expect(page.getByText(/^Bought/)).toHaveCount(0);
  // The complete result after them still has its card.
  await expect(page.getByText(/Prediction markets · NFL/)).toBeVisible();
});
