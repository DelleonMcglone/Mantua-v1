import { expect, test } from "@playwright/test";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";
import { mockFlowApi } from "../fixtures-flow.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/** Task 033 — the flow on a phone: a decision and its steps fit, touch-sized controls. */
test("the flow works on a phone: no sideways scroll, touch-sized controls", async ({ page }) => {
  await mockMobileApi(page);
  await mockFlowApi(page);
  await page.goto("/ops/flow?game=2026_13_NYJ_MIA&contract=tok-mia&origin=alert");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Continue" }).tap();
  await page
    .getByRole("group", { name: "Steps" })
    .getByRole("button", { name: /Research findings/ })
    .tap();
  await expect(page.getByRole("list", { name: "Timeline" })).toContainText("2 findings read");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const small = await page
    .locator("main button, main input, main select, main textarea, main summary")
    .evaluateAll(
      (els, min) =>
        els
          .filter((e) => e.getBoundingClientRect().height < min)
          .map((e) => e.outerHTML.slice(0, 60)),
      TOUCH_TARGET_PX,
    );
  expect(small).toEqual([]);
});
