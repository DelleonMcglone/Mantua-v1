import { expect, test } from "@playwright/test";
import { launchApp } from "../harness.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/** Standings on a phone: the switch is a touch target and the table fits. */
test("a standings table fits a phone, and the switch and the conference list are touch targets", async ({
  page,
}) => {
  await mockMobileApi(page);
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator("[data-sport-chip='ncaab']")
    .click();
  const view = page.getByRole("group", { name: "Games or standings" });
  for (const button of await view.getByRole("button").all()) {
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  await view.getByRole("button", { name: "Standings" }).click();
  await expect(page.getByTestId("standings-row").first()).toBeVisible();
  expect(
    (await page.getByTestId("standings-group-select").boundingBox())?.height,
  ).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  // The search is a touch target, and its results fit too.
  const search = page.getByTestId("standings-search");
  expect((await search.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  await search.fill("second");
  await expect(page.getByTestId("standings-group")).toHaveCount(5);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await search.fill("");
  // The national poll is the first table and fits; a conference follows.
  await expect(page.getByTestId("standings-group").getByRole("heading")).toHaveText(
    "AP Top 25 (Week 6)",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.getByTestId("standings-group-select").selectOption("America East Conference");
  // The streak column is left out on a narrow screen; the rest stay.
  await expect(page.getByRole("columnheader", { name: "Strk" })).toBeHidden();
  await expect(page.getByRole("columnheader", { name: "Pct" })).toBeVisible();
  await page.screenshot({
    path: `test-results/phone-standings-${String(page.viewportSize()?.width)}.png`,
  });
});

test("the conference or division switch is a touch target and division tables fit a phone", async ({
  page,
}) => {
  await mockMobileApi(page);
  await launchApp(page);
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Switch sport" })
    .locator("[data-sport-chip='nba']")
    .click();
  await page
    .getByRole("group", { name: "Games or standings" })
    .getByRole("button", { name: "Standings" })
    .click();
  const tables = page.getByRole("group", { name: "Conference or division tables" });
  for (const button of await tables.getByRole("button").all()) {
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  }
  await page.getByTestId("standings-by-division").click();
  await expect(page.getByTestId("standings-group")).toHaveCount(4);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
