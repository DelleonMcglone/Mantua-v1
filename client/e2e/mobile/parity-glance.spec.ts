import { expect, test, type Page } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";

/**
 * D-183 — on a phone, a league's page shows the live glance above its
 * games, as the NFL page does: each game in play that has a market, with
 * its prices, and a tap opens its market page. A soccer game shows its
 * three prices, home side first.
 */
async function openSport(page: Page, sport: string): Promise<void> {
  await mockMobileApi(page, { scheduleMarkets: true });
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator(`[data-sport-chip='${sport}']`)
    .click();
}

test("the NBA page shows the game in play with its two prices, and opens its market", async ({
  page,
}) => {
  await openSport(page, "nba");
  const glance = page.getByTestId("live-glance");
  await expect(glance).toBeVisible();
  const card = glance.getByTestId("glance-row");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("glance-prices")).toHaveText(/38¢ · .* 62¢/);
  await card.getByRole("button", { name: /^Open / }).click();
  await expect(page.getByTestId("schedule-market-page")).toBeVisible();
});

test("a Premier League game in play shows home first and its Draw price", async ({ page }) => {
  await openSport(page, "soccer");
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  const card = page.getByTestId("live-glance").getByTestId("glance-row");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("glance-prices")).toHaveText("ARS 47¢ · BOU 25¢ · Draw 29¢");
  await expect(card.getByRole("button", { name: "Open Arsenal v AFC Bournemouth" })).toBeVisible();
});
