import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Standings on a schedule league's page (multi-sport scheduling, P12): a
 * Games or Standings switch, each sport's own columns, one conference at
 * a time where there are many, and a plain message where none is stored.
 * Stored figures only: no price, no forecast.
 */
async function openLeague(page: Page, name: string): Promise<void> {
  await mockApi(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name, exact: true })
    .click();
  await expect(page.getByTestId("schedule-page")).toBeVisible();
}

const view = (page: Page) => page.getByRole("group", { name: "Games or standings" });

test("a league's standings show its tables in order, and the games come back", async ({ page }) => {
  await openLeague(page, "NBA");
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await view(page).getByRole("button", { name: "Standings" }).click();

  // The games and their step control give way to the tables.
  await expect(page.getByTestId("schedule-game")).toHaveCount(0);
  await expect(page.getByTestId("period-current")).toHaveCount(0);
  await expect(page.getByTestId("standings-season")).toHaveText("2026-27");
  await expect(page.getByTestId("standings")).toContainText(/Updated \w+ \d+/);
  const groups = page.getByTestId("standings-group");
  await expect(groups).toHaveCount(2);
  await expect(groups.first().getByRole("heading")).toHaveText("Eastern Conference");
  await expect(groups.first().getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "W",
    "L",
    "Pct",
    "GB",
    "Strk",
  ]);
  const top = groups.first().getByTestId("standings-row").first();
  await expect(top).toContainText("Boston Celtics");
  await expect(top.getByRole("cell")).toHaveText(["1", "17", "8", ".680", "-", "W5"]);
  await expect(page.getByTestId("standings")).not.toContainText(
    /%|probab|odds|chance|forecast|pick/i,
  );
  await expect(page.locator("[data-price-side]")).toHaveCount(0);
  await page.screenshot({ path: "test-results/standings-nba.png", fullPage: true });

  await view(page).getByRole("button", { name: "Games" }).click();
  await expect(page.getByTestId("schedule-game").first()).toBeVisible();
  await expect(page.getByTestId("standings")).toHaveCount(0);
});

test("soccer ranks by points with draws, and hockey with overtime losses", async ({ page }) => {
  await openLeague(page, "NHL");
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-group").first().getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "GP",
    "W",
    "L",
    "OTL",
    "Pts",
  ]);

  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "Soccer" })
    .click();
  await page
    .getByRole("list", { name: "Soccer leagues" })
    .getByRole("button", { name: /Premier League/ })
    .click();
  await view(page).getByRole("button", { name: "Standings" }).click();
  const table = page.getByTestId("standings-group");
  await expect(table).toHaveCount(1);
  await expect(table.getByRole("columnheader")).toHaveText([
    "Place",
    "Team",
    "P",
    "W",
    "D",
    "L",
    "GD",
    "Pts",
  ]);
  await expect(table.getByTestId("standings-row").first().getByRole("cell")).toHaveText([
    "1",
    "29",
    "17",
    "4",
    "8",
    "+13",
    "55",
  ]);
});

test("college shows one conference at a time, and a league with none stored says so", async ({
  page,
}) => {
  await openLeague(page, "NCAAB");
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-group")).toHaveCount(1);
  await expect(page.getByTestId("standings-group").getByRole("heading")).toHaveText(
    "America East Conference",
  );
  await page.getByTestId("standings-group-select").selectOption("Big Ten Conference");
  await expect(page.getByTestId("standings-group")).toHaveCount(1);
  await expect(page.getByTestId("standings-row").first()).toContainText("Purdue Boilermakers");

  // Between seasons, with no table stored: a plain message, and the way back.
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "WNBA", exact: true })
    .click();
  await view(page).getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-empty")).toContainText("No WNBA standings yet");
  await view(page).getByRole("button", { name: "Games" }).click();
  await expect(page.getByRole("heading", { name: "WNBA is between seasons" })).toBeVisible();
});
