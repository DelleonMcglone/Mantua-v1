import { expect, test } from "@playwright/test";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";
import { mockAssistantApi } from "../fixtures-assistant.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/** Task 032 — the assistant on a phone: no sideways scroll, touch-sized controls. */
test("the assistant reads on a phone: no sideways scroll, touch-sized controls", async ({
  page,
}) => {
  await mockMobileApi(page);
  await mockAssistantApi(page);
  await page.goto("/ops/assistant");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByLabel("Your question").fill("Analyze today's slate");
  await page.getByRole("button", { name: "Ask" }).tap();
  await expect(page.getByRole("list", { name: "Conversation" })).toContainText("Wait");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const small = await page
    .locator("main button, main input, main textarea, main summary")
    .evaluateAll(
      (els, min) =>
        els
          .filter((e) => e.getBoundingClientRect().height < min)
          .map((e) => e.outerHTML.slice(0, 60)),
      TOUCH_TARGET_PX,
    );
  expect(small).toEqual([]);
});

test("the figures under an answer scroll in their own box on a phone", async ({ page }) => {
  await mockMobileApi(page);
  await mockAssistantApi(page);
  await page.goto("/ops/assistant");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByLabel("Your question").fill("Show me the figures for this week");
  await page.getByRole("button", { name: "Ask" }).tap();
  const block = page.getByRole("region", { name: "Figures behind this answer" });
  await expect(block.getByRole("table")).toHaveCount(2);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
