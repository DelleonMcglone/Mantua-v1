import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { sseBody } from "../fixtures-visualizations.ts";
import { RECORD_FRAMES } from "../fixtures-research-models.ts";

/**
 * Task 119 — the calibration chart and the model comparison on a phone:
 * no horizontal overflow, the plot and its table both fit, and the models
 * open with a tap. The stream is scripted.
 */
test("the forecast record and the models fit a phone", async ({ page }) => {
  await mockMobileApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(RECORD_FRAMES) }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("how accurate is Mantua?");
  await dock.press("Enter");
  await expect(page.getByText("cannot tell Mantua from the reference price")).toBeVisible();

  const record = page.getByTestId("viz-calibration");
  await expect(record.getByTestId("calibration-plot")).toBeVisible();
  await expect(record.getByTestId("viz-bands").locator("tbody tr")).toHaveCount(3);
  const models = page.getByTestId("viz-model_comparison");
  await models.getByText("Show or hide the models").click();
  await expect(models.locator('[data-model-role="blend"]')).toBeVisible();

  const width = page.viewportSize()?.width ?? 0;
  for (const chart of await page.locator("[data-viz-id]").all()) {
    const box = await chart.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  // The table's last column is inside its card, not clipped.
  const table = await record.getByTestId("viz-bands").boundingBox();
  const card = await record.boundingBox();
  expect((table?.x ?? 0) + (table?.width ?? 0)).toBeLessThanOrEqual(
    (card?.x ?? 0) + (card?.width ?? 0),
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
