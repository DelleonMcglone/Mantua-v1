import { expect, test } from "@playwright/test";
import { launchApp, mockApi, openAsk } from "./harness.ts";

/**
 * Owner, 2026-12-10: every full-page panel (combo builder, support, public
 * page) is as wide as the home page's row of cards, not a slimmer column.
 * The row is now the two Mantua Intelligence cards. The two conversations
 * are no longer pages: they open in the floating Ask Mantua panel, which
 * has its own width and can be maximized.
 */
for (const opened of ["combos", "support"] as const) {
  test(`the ${opened} panel is as wide as the home page's card row`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await launchApp(page);
    const first = await page.getByTestId("research-card").boundingBox();
    const last = await page.getByTestId("agent-card").boundingBox();
    const left = first?.x ?? Number.NaN;
    const right = (last?.x ?? Number.NaN) + (last?.width ?? Number.NaN);

    // Neither has a home card: they open from anywhere by these events.
    const event = opened === "support" ? "mantua:open-support" : "mantua:open-combos";
    await page.evaluate((name) => window.dispatchEvent(new Event(name)), event);
    const card = page.getByTestId("panel-page").locator("> *").first();
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    const x = box?.x ?? Number.NaN;
    expect(Math.abs(x - left)).toBeLessThanOrEqual(1);
    expect(Math.abs(x + (box?.width ?? Number.NaN) - right)).toBeLessThanOrEqual(1);
  });
}

test("Ask Mantua opens as a 440 px panel in the corner and can be maximized", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await launchApp(page);
  await openAsk(page);
  const panel = page.getByTestId("ask-mantua-panel");
  const box = await panel.boundingBox();
  expect(box?.width).toBe(440);
  expect(box?.height).toBe(720); // 80% of the viewport
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(1440 - 16);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBe(900 - 16);

  await page.getByTestId("ask-maximize").click();
  await expect(panel).toHaveAttribute("data-maximized", "true");
  const big = await panel.boundingBox();
  expect(big?.width).toBe(1440 - 32);
  expect(big?.height).toBe(900 - 32);
});
