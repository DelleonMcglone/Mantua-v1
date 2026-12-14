import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Owner, 2026-12-10: every panel (analysis, agent, combo builder,
 * support, public page) must be as wide as the home page's row of cards,
 * not a slimmer column. Since 2026-12-14 the row is the agent and analyze
 * cards (Combos moved to the market page). The stream is scripted.
 */
const CARDS = {
  agent: "Create / Manage Sports Agent",
  analyze: "Analyze today's games, matchups and markets",
} as const;

for (const opened of ["analyze", "agent", "combos", "support"] as const) {
  test(`the ${opened} panel is as wide as the home page's card row`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await page.route("**/api/analyze/chat", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ type: "text", delta: "Here is the slate." })}\n\ndata: ${JSON.stringify({ type: "done" })}\n\n`,
      }),
    );
    await launchApp(page);
    const agentCard = page.getByRole("button", { name: CARDS.agent });
    const lastCard = page.getByRole("button", { name: CARDS.analyze });
    const left = (await agentCard.boundingBox())?.x ?? Number.NaN;
    const lastBox = await lastCard.boundingBox();
    const right = (lastBox?.x ?? Number.NaN) + (lastBox?.width ?? Number.NaN);

    // Support and Combos have no home card: they open from anywhere by
    // these events. The public-page panel sits in the same wrapper.
    if (opened === "support") {
      await page.evaluate(() => window.dispatchEvent(new Event("mantua:open-support")));
    } else if (opened === "combos") {
      await page.evaluate(() => window.dispatchEvent(new Event("mantua:open-combos")));
    } else {
      await page.getByRole("button", { name: CARDS[opened] }).click();
    }
    const card = page.getByTestId("panel-page").locator("> *").first();
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    const x = box?.x ?? Number.NaN;
    expect(Math.abs(x - left)).toBeLessThanOrEqual(1);
    expect(Math.abs(x + (box?.width ?? Number.NaN) - right)).toBeLessThanOrEqual(1);
  });
}
