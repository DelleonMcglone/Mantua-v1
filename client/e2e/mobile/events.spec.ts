import { expect, test } from "@playwright/test";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";
import { mockEventsApi } from "../fixtures-events.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/**
 * Task 031 — the events page on a phone: readable with no sideways
 * scrolling, every control a touch target.
 */
test("the events page reads on a phone: no sideways scroll, touch-sized controls", async ({
  page,
}) => {
  await mockMobileApi(page);
  await mockEventsApi(page);
  await page.goto("/ops/events");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Show events" }).tap();
  await expect(page.getByRole("heading", { name: "Events", exact: true })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const small = await page
    .locator("main button, main input, main select")
    .evaluateAll(
      (els, min) =>
        els
          .filter((e) => e.getBoundingClientRect().height < min)
          .map((e) => e.outerHTML.slice(0, 60)),
      TOUCH_TARGET_PX,
    );
  expect(small).toEqual([]);
  await expect(page.locator("[data-alert='7']")).toBeVisible();
});
