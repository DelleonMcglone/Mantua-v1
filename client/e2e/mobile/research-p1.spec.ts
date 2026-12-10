import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { LIVE_FRAMES, sseBody } from "../fixtures-visualizations.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/**
 * Task 118 — the live scoreboard and the expected-value calculator on a
 * phone: no horizontal overflow, tables fit, and the calculator's fields
 * can be used. The stream is scripted.
 */
test("the scoreboard and the calculator fit a phone", async ({ page }) => {
  await mockMobileApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(LIVE_FRAMES) }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("how is the Seahawks game going?");
  await dock.press("Enter");
  await expect(page.getByText("turned it over three times")).toBeVisible();

  const calc = page.getByTestId("viz-ev_simulator");
  await calc.getByText("Open or close the calculator").click();
  const price = calc.getByLabel(/Price/);
  await price.fill("64");
  await expect(calc.getByTestId("ev-result")).toContainText("+$4.00");
  // A field is tall enough to tap comfortably next to its neighbours.
  expect((await price.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(TOUCH_TARGET_PX - 8);

  const width = page.viewportSize()?.width ?? 0;
  for (const chart of await page.locator("[data-viz-id]").all()) {
    const box = await chart.boundingBox();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  }
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.getByTestId("viz-periods")).toContainText("Q3 now");
});
