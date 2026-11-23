import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./harness.ts";
import { mockEventsApi } from "./fixtures-events.ts";

/**
 * Task 031 — the operator's events page: the operator key goes as the
 * bearer token, the monitor's health and latency, each alert saying what
 * happened, what it affects and what Mantua did, the events with their
 * sources and actions, an unexplained move flagged in words, and nothing
 * that trades.
 */
async function open(page: Page) {
  await mockApi(page);
  const api = await mockEventsApi(page);
  await page.goto("/ops/events");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Show events" }).click();
  await expect(page.getByRole("heading", { name: "Monitor health" })).toBeVisible();
  return api;
}

test("alerts say what happened, what they affect and what Mantua did", async ({ page }) => {
  const api = await open(page);
  expect(api.auth).toEqual(["Bearer ops-key-e2e"]);
  const alert = page.locator("[data-alert='7']");
  await expect(alert).toContainText("High priority");
  await expect(alert.getByRole("heading", { name: "What happened" })).toBeVisible();
  await expect(alert).toContainText("paper position on 2026_12_WAS_ARI");
  await expect(alert).toContainText("invalidated trade preview PV-ARI");
  await expect(alert).toContainText("Delivered: in-app shown");
  await alert.getByRole("link", { name: "Details" }).click();
  await expect(page).toHaveURL(/#E-beck$/);
});

test("events list their sources, severity rule, reaction and actions; unexplained moves are flagged", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByText("Latency: news 4 min (target 15)")).toBeVisible();
  const events = page.getByRole("list", { name: "Events" });
  await expect(events).toContainText("S-1 quarterback status");
  await expect(events).toContainText(
    "Sources: news: research_finding (established); status: official_report (official).",
  );
  await expect(events).toContainText("-5.0 points (moved)");
  await expect(events).toContainText("Unexplained market move");
  await expect(events).toContainText("the market may know something Mantua doesn't");
});

test("nothing on the page trades or changes Mantua's numbers", async ({ page }) => {
  await open(page);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/buy now|place order|trade live|hurry/i);
  await expect(page.getByRole("button", { name: /order|trade|buy|sell/i })).toHaveCount(0);
});
