import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { CALIBRATION_FRAMES } from "../fixtures-calibration.ts";
import { sseBody } from "../fixtures-visualizations.ts";

/**
 * Task 119 — the forecast-record chart and the model row of the
 * probability chart on a phone: nothing overflows sideways and the chart's
 * key sits under the plot rather than squeezed beside it. The stream is
 * scripted.
 */
test("the forecast record and the model comparison fit a phone", async ({ page }) => {
  await mockMobileApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody(CALIBRATION_FRAMES),
    }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("how has Mantua's model done?");
  await dock.press("Enter");
  await expect(page.getByText("still too small")).toBeVisible();

  const chart = page.getByTestId("viz-calibration");
  await expect(chart.getByTestId("viz-bins")).toBeVisible();
  // The key reads as lines of text, not a one-word-wide column.
  const key = await chart.getByText("Dashed line: predicted and observed agree.").boundingBox();
  expect(key?.width ?? 0).toBeGreaterThan(180);

  const width = page.viewportSize()?.width ?? 0;
  for (const viz of await page.locator("[data-viz-id]").all()) {
    const box = await viz.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
