import { expect, test } from "@playwright/test";
import { CHIEFS_GAME, slate } from "./fixtures.ts";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Beta iteration 5 — one Mantua score per market. Every upcoming game on
 * the league page shows the model's probability and its gap to the price
 * on screen as the edge, calculated the same way for each; with the score
 * off the rows are as before.
 */
test("every upcoming game shows the Mantua score and its edge", async ({ page }) => {
  await mockApi(page);
  // The league page shows Sunday-to-Saturday weeks, and the shared quiet
  // game starts 30 hours out: from Friday evening on it falls into next
  // week and this test saw one score. Here it starts 30 s after the
  // Chiefs game instead (same local day, still in order).
  await page.route("**/api/sports/slate**", (route) => {
    const league = new URL(route.request().url()).searchParams.get("league");
    if (league && league !== "nfl") return route.fallback();
    const body = slate();
    const nfl = body.leagues.nfl;
    nfl.events = nfl.events.map((e) =>
      e.providerEventId === "401547402" ? { ...e, startsAt: CHIEFS_GAME.startsAt + 30 } : e,
    );
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await page.route("**/api/markets/scores", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "on",
        model: "v_adjustments",
        method:
          "Mantua's model: a team rating from results, home field and the starting quarterbacks",
        note: "Model disagreement is Mantua's probability minus the market's for the same team.",
        scores: [
          // Price 50¢ for the home team: Mantua 56.0% is +6.0 points on the home side.
          { providerEventId: "401547401", homeBps: 5600, computedAt: "2026-12-07T12:00:00.000Z" },
          // Price 60¢ for the home team: Mantua 55.0% is +5.0 points on the away side (45.0% vs 40¢).
          { providerEventId: "401547402", homeBps: 5500, computedAt: "2026-12-07T12:00:00.000Z" },
        ],
      }),
    }),
  );
  await launchApp(page);
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();

  const rows = page.getByTestId("game-row");
  await expect(rows.first()).toBeVisible();
  const scores = page.getByTestId("mantua-score");
  await expect(scores).toHaveCount(2);
  await expect(scores.nth(0)).toContainText("56.0%");
  await expect(scores.nth(0).getByTestId("mantua-edge")).toContainText("+6.0 pts");
  // Audit A-1 (2026-12-16): the gap is a model disagreement, never called an edge.
  await expect(scores.nth(0).getByTestId("mantua-edge")).toContainText("Model disagreement");
  await expect(scores.nth(0).getByTestId("mantua-edge")).not.toContainText("Edge");
  await expect(scores.nth(1)).toContainText("45.0%");
  await expect(scores.nth(1).getByTestId("mantua-edge")).toContainText("+5.0 pts");

  // No sideways scroll at any width the suite runs at.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: "test-results/mantua-score.png" });
});

test("with the score off the games show no score line", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/markets/scores", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: "off", scores: [] }),
    }),
  );
  await launchApp(page);
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();
  await expect(page.getByTestId("game-row").first()).toBeVisible();
  await expect(page.getByTestId("mantua-score")).toHaveCount(0);
});
