import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * The Combo Builder's door (owner, 2026-12-14): no Combos card on the home
 * page; a compact, full-width button directly above the Buy/Sell ticket on
 * a league's market page opens the builder.
 */
test("the combo button sits above the ticket on the market page and opens the builder", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await launchApp(page);
  await expect(
    page.getByRole("button", { name: "Build a combo across today's games" }),
  ).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NFL", exact: true })
    .click();
  const entry = page.getByTestId("combo-entry");
  await expect(entry).toHaveText("Build a combo across today's games");
  // Full width of the ticket column, directly above the ticket.
  // The ticket is the next thing in the column (a game is picked on open).
  const ticket = entry.locator("xpath=following-sibling::*[1]");
  await expect(ticket).toContainText(/buy.*sell|Pick a price/i);
  const e = await entry.boundingBox();
  const t = await ticket.boundingBox();
  expect(e && t && e.y + e.height <= t.y).toBe(true);
  expect(e && t && t.y - (e.y + e.height) < 40).toBe(true);
  const column = await entry.locator("..").boundingBox();
  expect(Math.abs((e?.width ?? 0) - (column?.width ?? -1))).toBeLessThanOrEqual(1);

  await page.screenshot({ path: "test-results/combo-entry-market.png" });
  await entry.click();
  await expect(page.getByTestId("combo-builder")).toBeVisible();
});

test("the builder says when the legs are on different days", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const noon = Date.UTC(2027, 0, 15, 17) / 1000;
  const legs = [
    {
      providerEventId: "e1",
      outcomeIndex: 0,
      teamName: "Kansas City Chiefs",
      opponentName: "Las Vegas Raiders",
      league: "nfl",
      kickoffAt: noon,
    },
    {
      providerEventId: "e2",
      outcomeIndex: 1,
      teamName: "Buffalo Bills",
      opponentName: "New York Jets",
      league: "nfl",
      kickoffAt: noon + 24 * 3600,
    },
  ];
  await page.addInitScript((draft) => {
    sessionStorage.setItem("mantua:combo-draft", draft);
  }, JSON.stringify(legs));
  await mockApi(page);
  await launchApp(page);
  await page.evaluate(() => window.dispatchEvent(new Event("mantua:open-combos")));
  await expect(page.getByTestId("combo-days-apart")).toHaveText(
    /same day\. These are on Fri, Jan 15 and Sat, Jan 16\./,
  );
  await page.getByRole("button", { name: "Remove Buffalo Bills from the combo" }).click();
  await expect(page.getByTestId("combo-days-apart")).toHaveCount(0);
});

test("the builder marks a saved leg whose game has started", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const now = Math.floor(Date.now() / 1000);
  const legs = [
    {
      providerEventId: "e1",
      outcomeIndex: 0,
      teamName: "Kansas City Chiefs",
      opponentName: "Las Vegas Raiders",
      league: "nfl",
      kickoffAt: now - 600,
    },
    {
      providerEventId: "e2",
      outcomeIndex: 1,
      teamName: "Buffalo Bills",
      opponentName: "New York Jets",
      league: "nfl",
      kickoffAt: now + 3600,
    },
  ];
  await page.addInitScript((draft) => {
    sessionStorage.setItem("mantua:combo-draft", draft);
  }, JSON.stringify(legs));
  await mockApi(page);
  await launchApp(page);
  await page.evaluate(() => window.dispatchEvent(new Event("mantua:open-combos")));
  await expect(page.getByTestId("combo-legs-started")).toContainText(
    "Kansas City Chiefs has started",
  );
  await expect(page.getByTestId("combo-leg-started")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove Kansas City Chiefs from the combo" }).click();
  await expect(page.getByTestId("combo-legs-started")).toHaveCount(0);
});
