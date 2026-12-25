import { expect, test } from "@playwright/test";
import { mockApi } from "./harness.ts";

/**
 * D-201 — a first visit to any public address is the app itself: no landing
 * page, no access code, no step in between.
 */
test("a first visit to the root is the home page, with nothing before it", async ({ page }) => {
  await mockApi(page);
  const visited: string[] = [];
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) visited.push(new URL(f.url()).pathname);
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "NFL", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /log in/i }).first()).toBeVisible();
  await expect(page.getByLabel("Access code")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(new Set(visited)).toEqual(new Set(["/"]));
  // What a search result and a shared link show.
  await expect(page).toHaveTitle("Mantua");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\S/);
  // The legal pages stay one click away.
  await page.getByRole("button", { name: "Terms of Use" }).first().click();
  await expect(page.getByRole("heading", { name: "Terms of Use" })).toBeVisible();
});

test("the old landing address opens the home page", async ({ page }) => {
  await mockApi(page);
  await page.goto("/waitlist");
  await expect(page.getByRole("button", { name: "NFL", exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("/login opens the sign-in over the home page, at the age step", async ({ page }) => {
  await mockApi(page);
  await page.goto("/login");
  await expect(page.getByTestId("eligibility-gate")).toBeVisible();
  await page.getByTestId("eligibility-not-now").click();
  await expect(page.getByRole("button", { name: "NFL", exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});
