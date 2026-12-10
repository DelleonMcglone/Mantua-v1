import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";
import { CALIBRATION_FRAMES } from "./fixtures-calibration.ts";
import { sseBody } from "./fixtures-visualizations.ts";

/**
 * Task 119 — research UI P1, part 2: the calibration chart from the new
 * read-only tool, and the model's role, version and distance from the line
 * in the matchup probability chart. The stream is scripted.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody(CALIBRATION_FRAMES),
    }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("how accurate is Mantua?");
  await dock.press("Enter");
  await expect(page.getByText("still too small to compare")).toBeVisible();
});

test("the calibration record draws its bands, sample and a matched Brier pair", async ({
  page,
}) => {
  // The read has its own source pill, like every other Mantua read.
  await expect(page.getByTestId("source-pill").first()).toContainText("forecast record");
  const chart = page.getByTestId("viz-calibration");
  await expect(chart.getByTestId("viz-sample")).toHaveText("56 settled games");
  await expect(chart).toContainText("one model version");
  // One point per band with games; the empty band has none.
  await expect(chart.locator("circle")).toHaveCount(3);
  await expect(chart.locator('circle[data-enough="true"]')).toHaveCount(1);
  // The table carries every number, and marks the short bands.
  const full = chart.locator('[data-band="6000"]');
  await expect(full).toContainText("60–70%");
  await expect(full).toContainText("31");
  await expect(full).toContainText("64.5%");
  await expect(full).toContainText("61.3%");
  await expect(full).not.toContainText("too few");
  await expect(chart.locator('[data-band="7000"]')).toContainText("too few");
  await expect(chart.locator('[data-band="5000"]')).toHaveCount(0);
  // Matched, and no "better" word on 56 games.
  const brier = chart.getByTestId("viz-brier");
  await expect(brier).toContainText("Brier score on the same 56 games (lower is better)");
  await expect(brier).toContainText("0.198");
  await expect(brier).toContainText("0.178");
  await expect(brier).toContainText("Too few to compare: 56 games, and 100 are needed");
  await expect(brier).not.toContainText("score is lower");
  await expect(chart).toContainText("shadow models, a model served from the live store");
});

test("the probability chart says what each number is and what is in production", async ({
  page,
}) => {
  const chart = page.getByTestId("viz-matchup_probability");
  const model = chart.locator('[data-source="mantua_model"]');
  await expect(model).toContainText("a model's estimate, not a price");
  await expect(model.getByTestId("viz-vs-line")).toHaveText(
    "Philadelphia Eagles +4.0 pp vs the line",
  );
  await expect(chart.locator('[data-source="sportsbook"]')).toContainText("reference");
  await expect(chart.locator('[data-source="mantua_market"]')).toContainText(
    "executable on Mantua",
  );
  const status = chart.getByTestId("viz-model-status");
  // Task 122 — the served model's version and provenance statement are internal.
  await expect(chart).not.toContainText("Served for this game");
  await expect(chart).not.toContainText("version");
  await expect(status).not.toContainText("v_adjustments");
  await expect(status).toContainText("no ensemble or average of several models is served");
  await expect(status).not.toContainText("production model");
  // No blend was sent, so there is no blend row.
  await expect(chart.locator('[data-source="mantua_blend"]')).toHaveCount(0);
});
