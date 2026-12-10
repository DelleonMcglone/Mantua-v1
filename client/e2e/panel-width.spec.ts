import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Owner, 2026-12-10: every panel (analysis, agent, combo builder,
 * support, public page) must be as wide as the home page's row of cards
 * (agent card to combo card), not a slimmer column. The stream is scripted.
 */
const CARDS = {
  agent: "Create / Manage Sports Agent",
  analyze: "Analyze today's NFL games, matchups, and markets",
  combos: "Build a combo across today's games",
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
    const comboCard = page.getByRole("button", { name: CARDS.combos });
    const left = (await agentCard.boundingBox())?.x ?? Number.NaN;
    const comboBox = await comboCard.boundingBox();
    const right = (comboBox?.x ?? Number.NaN) + (comboBox?.width ?? Number.NaN);

    // Support has no home card: it opens from anywhere by this event. The
    // public-page panel sits in the same wrapper.
    if (opened === "support") {
      await page.evaluate(() => window.dispatchEvent(new Event("mantua:open-support")));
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
