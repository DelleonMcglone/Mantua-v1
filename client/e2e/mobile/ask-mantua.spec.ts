import { expect, test } from "@playwright/test";
import { launchApp, minimizeAsk, openAsk, signIn } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/**
 * Owner, 2026-12-14 — on a phone the Ask Mantua button is a full touch
 * target in the thumb's corner, the panel it opens fills the screen, and
 * Manage Agent lands on the profile's own Agent tab.
 */
test("the Ask Mantua button is a touch target and its panel fills the phone", async ({ page }) => {
  await mockMobileApi(page);
  await launchApp(page);
  await expect(page.getByTestId("command-input")).toHaveCount(0);
  const launcher = page.getByTestId("ask-mantua-launcher");
  const size = page.viewportSize();
  const button = await launcher.boundingBox();
  expect(button?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(size?.width ?? 0);
  expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(size?.height ?? 0);

  const input = await openAsk(page);
  const panel = await page.getByTestId("ask-mantua-panel").boundingBox();
  expect(panel?.x).toBe(0);
  expect(panel?.y).toBe(0);
  expect(panel?.width).toBe(size?.width);
  expect(panel?.height).toBe(size?.height);
  // Only one way to size it on a phone: there is nothing to maximize.
  await expect(page.getByTestId("ask-maximize").filter({ visible: true })).toHaveCount(0);
  const minimize = await page.getByTestId("ask-minimize").filter({ visible: true }).boundingBox();
  expect(minimize?.width).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(minimize?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);

  // The draft is still there after minimizing.
  await input.fill("half a thought");
  await minimizeAsk(page);
  await expect(launcher).toBeVisible();
  await launcher.click();
  await expect(input).toHaveValue("half a thought");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the two intelligence cards stack, and Manage Agent opens the profile's Agent tab", async ({
  page,
}) => {
  await mockMobileApi(page);
  await page.route("**/api/agent/portfolio**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        address: "0x0eea000000000000000000000000000000009c03",
        balances: [],
        positions: [],
        transactions: [],
      }),
    }),
  );
  await launchApp(page);
  await signIn(page);
  const research = await page.getByTestId("research-card").boundingBox();
  const agent = await page.getByTestId("agent-card").boundingBox();
  expect(agent?.y).toBeGreaterThanOrEqual((research?.y ?? 0) + (research?.height ?? 0));
  expect(agent?.width).toBe(research?.width);

  await page.getByTestId("agent-card").getByRole("button", { name: "Manage Agent" }).click();
  await expect(page.getByTestId("mobile-profile")).toBeVisible();
  await expect(page.getByTestId("profile-tab-agent")).toHaveAttribute("data-state", "active");
});
