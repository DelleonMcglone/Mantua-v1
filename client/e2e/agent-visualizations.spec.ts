import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";
import { ANALYSIS, RESEARCH_FRAMES, sseBody } from "./fixtures-visualizations.ts";

/**
 * Task 116 — the Sports Agent draws the same read-only charts as the
 * analyst, beside the cards it already had: nothing about a card, a pill
 * or the confirm step changes. The agent stream is scripted.
 */
const frames = [{ type: "session", sessionId: "s1" }, ...RESEARCH_FRAMES];

test.beforeEach(async ({ page }) => {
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
});

async function play(page: Parameters<typeof launchApp>[0], body: string) {
  await page.route("**/api/agent/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body }),
  );
  await launchApp(page);
  await signIn(page);
  await page.getByText("Create / Manage Sports Agent").first().click();
  await page.getByTestId("agent-starter-prompt").first().click();
}

test("the agent shows the charts and keeps its matchup card", async ({ page }) => {
  await play(page, sseBody(frames));
  await expect(page.getByText("The widest gap on the slate")).toBeVisible();

  // The existing card is still there, with its own numbers.
  const card = page.getByTestId("matchup-brief-card");
  await expect(card).toContainText("Philadelphia Eagles vs Dallas Cowboys");
  await expect(card).toContainText("Monitor");

  // The same six charts the analyst draws from the same results.
  await expect(page.locator("[data-viz-id]")).toHaveCount(6);
  const probability = page.getByTestId("viz-matchup_probability");
  await expect(probability.locator('[data-source="mantua_model"]')).toContainText("68.0%");
  await expect(page.getByTestId("viz-divergence").getByRole("img")).toHaveCount(5);
  // The chart sits with the card of the read it came from.
  const chartY = (await probability.boundingBox())?.y ?? Number.NaN;
  const cardY = (await card.boundingBox())?.y ?? Number.NaN;
  expect(chartY).toBeLessThan(cardY);
  // Data reads that draw nothing stay source pills; a failed read stays an error.
  await expect(page.getByTestId("source-pill").first()).toBeVisible();
});

test("a consensus-served analysis draws no model, and a live one draws no chart", async ({
  page,
}) => {
  const consensus = { ...ANALYSIS, production: { source: "market consensus", model: null } };
  const live = {
    ...ANALYSIS,
    game: { ...ANALYSIS.game, providerEventId: "402" },
    brief: { ...ANALYSIS.brief, status: "live" },
  };
  await play(
    page,
    sseBody([
      { type: "session", sessionId: "s1" },
      { type: "tool_start", id: "c1", tool: "mantua_analyze_market", args: {} },
      { type: "tool_result", id: "c1", tool: "mantua_analyze_market", ok: true, data: consensus },
      { type: "tool_start", id: "c2", tool: "mantua_analyze_market", args: {} },
      { type: "tool_result", id: "c2", tool: "mantua_analyze_market", ok: true, data: live },
      { type: "text", delta: "Mantua is serving the market consensus here." },
      { type: "done" },
    ]),
  );
  await expect(page.getByText("serving the market consensus here")).toBeVisible();
  const probability = page.getByTestId("viz-matchup_probability");
  await expect(probability).toHaveCount(1);
  await expect(probability.locator('[data-source="mantua_model"]')).toHaveCount(0);
  await expect(probability).toContainText("no separate model number");
  // Both analyses keep their cards; only the pregame one has charts.
  await expect(page.getByTestId("matchup-brief-card")).toHaveCount(2);
});
