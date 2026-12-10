import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Owner, 2026-12-10: the analysis opened from the home page must be as
 * wide as the home page's row of cards (agent card to combo card), not a
 * slimmer column. The stream is scripted.
 */
test("the analysis panel is as wide as the home page's card row", async ({ page }) => {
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
  const agentCard = page.getByRole("button", { name: "Create / Manage Sports Agent" });
  const comboCard = page.getByRole("button", { name: "Build a combo across today's games" });
  const left = (await agentCard.boundingBox())?.x ?? Number.NaN;
  const comboBox = await comboCard.boundingBox();
  const right = (comboBox?.x ?? Number.NaN) + (comboBox?.width ?? Number.NaN);

  await page.getByRole("button", { name: /Analyze today's NFL games/ }).click();
  const card = page.getByTestId("panel-page").locator("> *").first();
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  expect(Math.abs((box?.x ?? Number.NaN) - left)).toBeLessThanOrEqual(1);
  expect(Math.abs((box?.x ?? Number.NaN) + (box?.width ?? Number.NaN) - right)).toBeLessThanOrEqual(
    1,
  );
});
