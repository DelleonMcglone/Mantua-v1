import { expect, test } from "@playwright/test";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";
import {
  CARD_COUNT,
  CLOSING,
  factCard,
  frames,
  mockChat,
  pageOverflow,
} from "../fixtures-fact-cards.ts";
import { launchApp, openAsk } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/** The home chat's result cards on a phone: wide tables scroll in their own box. */
for (const carded of [true, false])
  test(`${carded ? "the result cards fit" : "a reply without cards is unchanged on"} a phone`, async ({
    page,
  }) => {
    await mockMobileApi(page);
    const asked = await mockChat(page, frames(carded));
    await launchApp(page);
    const dock = await openAsk(page);
    await dock.fill("tell me about the Gulls and the Eagles");
    await dock.press("Enter");
    await expect(page.getByText(CLOSING)).toBeVisible();
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
    const cards = page.locator('[data-testid="fact-card"], [data-testid="agent-result-card"]');
    if (!carded) {
      await expect(cards).toHaveCount(0);
      return;
    }
    await expect(cards).toHaveCount(CARD_COUNT + 4);
    const width = page.viewportSize()?.width ?? 0;
    const wide = await cards.evaluateAll(
      (els, w) =>
        els
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.left < 0 || b.right > w || e.scrollWidth > e.clientWidth;
          })
          .map((e) => e.getAttribute("aria-label") ?? e.textContent.slice(0, 40)),
      width,
    );
    expect(wide).toEqual([]);

    // The last column is reached inside the table's own box.
    const table = factCard(page, "Prices and costs by platform").getByRole("region").first();
    await table.evaluate((e) => {
      e.scrollLeft = e.scrollWidth;
    });
    expect(await table.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
    expect(await pageOverflow(page)).toBeLessThanOrEqual(0);

    const small = await page
      .locator('[data-testid="card-follow-ups"] button, [data-testid="fact-card"] summary')
      .evaluateAll(
        (els, min) =>
          els.filter((e) => e.getBoundingClientRect().height < min).map((e) => e.textContent),
        TOUCH_TARGET_PX,
      );
    expect(small).toEqual([]);
    await page
      .getByTestId("card-follow-ups")
      .getByRole("button", { name: "What would change this read?" })
      .tap();
    await expect.poll(() => asked.length).toBe(2);
  });
