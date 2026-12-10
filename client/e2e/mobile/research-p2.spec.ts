import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { ANALYSIS, read, sseBody } from "../fixtures-visualizations.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/**
 * Task 120 — chart follow-up prompts on a phone: they wrap inside the
 * thread, each is tall enough to tap, and nothing overflows sideways.
 */
test("chart prompts wrap and can be tapped on a phone", async ({ page }) => {
  await mockMobileApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody([
        ...read("a1", "mantua_analyze_market", ANALYSIS),
        { type: "text", delta: "The Eagles are the favourite." },
        { type: "done" },
      ]),
    }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("analyze the Eagles and Cowboys");
  await dock.press("Enter");
  await expect(page.getByText("The Eagles are the favourite.")).toBeVisible();

  const chips = page.getByTestId("chart-follow-ups").getByRole("button");
  await expect(chips).toHaveCount(3);
  const width = page.viewportSize()?.width ?? 0;
  for (const chip of await chips.all()) {
    const box = await chip.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
