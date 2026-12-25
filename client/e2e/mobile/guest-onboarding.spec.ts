import { expect, test } from "@playwright/test";
import { launchApp, openAsk } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/**
 * D-201 on a phone: the sign-in prompt and the age step fit the screen,
 * their buttons are touch targets, and the login follows.
 */
test("the sign-in prompt, age step and login fit a phone", async ({ page }) => {
  await mockMobileApi(page, { noAgeAttestation: true });
  await page.route("**/api/analyze/allowance", (route) =>
    route.fulfill({ json: { limit: 3, remaining: 0 } }),
  );
  await launchApp(page);
  await openAsk(page);
  const size = page.viewportSize();
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const signIn = page.getByTestId("guest-notice").getByRole("button");
  await expect(signIn).toHaveText("Sign in to continue");
  expect((await signIn.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await signIn.click();

  const gate = page.getByTestId("eligibility-gate");
  await expect(gate).toBeVisible();
  await expect
    .poll(async () => {
      const box = await gate.boundingBox();
      return (
        box !== null &&
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + box.width <= width &&
        box.y + box.height <= height
      );
    })
    .toBe(true);
  for (const id of ["eligibility-continue", "eligibility-not-now"])
    expect((await page.getByTestId(id).boundingBox())?.height).toBeGreaterThanOrEqual(
      TOUCH_TARGET_PX,
    );
  await page.getByTestId("confirm-age").check();
  await page.getByTestId("confirm-terms").check();
  await page.getByTestId("eligibility-continue").click();
  await expect(page.getByText("Log in or sign up")).toBeVisible();
  await page.getByRole("button", { name: /google/i }).click();
  await expect(gate).toHaveCount(0);
  await expect(page.getByTestId("guest-notice")).toHaveCount(0);
});
