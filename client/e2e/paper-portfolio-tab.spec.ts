import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";

/**
 * Beta session 2026-12-06 — the paper portfolio was hard to find inside the
 * live portfolio. It has its own tab now, between Agent and Activity, and
 * nothing simulated shows anywhere else on the profile.
 */
test("the portfolio tabs run Agent → Paper Portfolio → Activity, and paper lives only in its tab", async ({
  page,
}) => {
  await mockApi(page, { termsAccepted: true });
  await launchApp(page);
  await signIn(page);
  await page
    .getByRole("button", { name: /account|profile|0x/i })
    .first()
    .click();
  await page.getByRole("menuitem", { name: /profile/i }).click();

  const tabs = page.locator('[data-testid^="portfolio-tab-"]');
  await expect(tabs).toHaveText([/^Assets/, /^Positions/, /^Agent/, "Paper Portfolio", "Activity"]);

  // Not on the profile, and not in the live tabs.
  await expect(page.getByTestId("paper-portfolio")).toHaveCount(0);
  for (const tab of ["assets", "positions", "agent", "activity"]) {
    await page.getByTestId(`portfolio-tab-${tab}`).click();
    await expect(page.getByTestId("paper-portfolio")).toHaveCount(0);
  }

  await page.getByTestId("portfolio-tab-paper").click();
  await expect(page.getByTestId("paper-portfolio")).toBeVisible();
  await expect(page.getByTestId("paper-portfolio")).toContainText("Paper portfolio · simulated");
});
