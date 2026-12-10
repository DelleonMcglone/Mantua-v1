import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { RESEARCH_FRAMES, sseBody } from "../fixtures-visualizations.ts";

/**
 * Task 116 — the research charts on a phone: every chart fits the
 * viewport with no horizontal overflow, long team names wrap, and the
 * time-range buttons can be pressed. The stream is scripted.
 */
test("the research charts fit a phone", async ({ page }) => {
  await mockMobileApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody(RESEARCH_FRAMES),
    }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("analyze the Eagles and Cowboys");
  await dock.press("Enter");
  await expect(page.getByText("The widest gap on the slate")).toBeVisible();

  const charts = page.locator("[data-viz-id]");
  await expect(charts).toHaveCount(7);
  const width = page.viewportSize()?.width ?? 0;
  for (const chart of await charts.all()) {
    const box = await chart.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  // Task 121 — charts that share a row on a wide panel stack on a phone.
  const stacked = await page.evaluate(() => {
    const rect = (id: string) =>
      document.querySelector(`[data-testid="${id}"]`)?.getBoundingClientRect();
    const bars = rect("viz-matchup_probability");
    const teams = rect("viz-team_comparison");
    if (!bars || !teams) return null;
    return { below: teams.y >= bars.bottom, sameWidth: teams.width === bars.width };
  });
  expect(stacked).toEqual({ below: true, sameWidth: true });

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  // The whole name is on the page, wrapped rather than cut off.
  await expect(page.getByTestId("viz-divergence")).toContainText("San Francisco 49ers");
  const range = page.getByRole("group", { name: "Time range" }).getByRole("button").first();
  await range.scrollIntoViewIfNeeded();
  await range.click();
  await expect(range).toHaveAttribute("aria-pressed", "true");
});
