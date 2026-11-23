import { expect, test } from "@playwright/test";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";
import { mockPreviewApi, PREVIEW } from "../fixtures-preview.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/**
 * Task 028 — the trade preview on a phone: every section readable with no
 * horizontal scrolling, money at risk visible like expected value, and
 * every control a touch target.
 */
test("the trade preview reads on a phone: no sideways scroll, touch-sized controls", async ({
  page,
}) => {
  await mockMobileApi(page);
  await mockPreviewApi(page);
  await page.goto("/ops/preview");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByLabel("Contract (token id)").fill("tok-mia");
  await page.getByLabel("Paper account").fill("paper-a");
  await page.getByRole("button", { name: "Preview", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "9. Portfolio impact" })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  for (const s of PREVIEW.sections)
    await expect(page.locator(`section[data-section='${s.id}']`)).toBeVisible();
  await expect(page.locator("[data-number='max_loss']")).toBeVisible();
  const small = await page
    .locator("main button, main input:not([type=checkbox]), main select")
    .evaluateAll(
      (els, min) =>
        els
          .filter((e) => e.getBoundingClientRect().height < min)
          .map((e) => e.outerHTML.slice(0, 60)),
      TOUCH_TARGET_PX,
    );
  expect(small).toEqual([]);
  await page.getByRole("checkbox").tap();
  await page.getByRole("button", { name: "Confirm paper order" }).tap();
  await expect(page.getByRole("status")).toContainText("Paper order placed");
});
