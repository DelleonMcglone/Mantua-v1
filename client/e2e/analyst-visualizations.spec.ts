import { expect, test } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";
import { RESEARCH_FRAMES, sseBody } from "./fixtures-visualizations.ts";

/**
 * Task 116 — the logged-out analyst draws charts from the tool results it
 * already receives: beside the source pill of the read they came from,
 * with the prose and the pills unchanged. The stream is scripted.
 */
test.beforeEach(async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody(RESEARCH_FRAMES),
    }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("analyze the Eagles and Cowboys");
  await dock.press("Enter");
  await expect(page.getByText("The widest gap on the slate")).toBeVisible();
});

test("an analysis draws probability, team comparison and the recorded line", async ({ page }) => {
  const probability = page.getByTestId("viz-matchup_probability");
  await expect(probability).toHaveCount(1);
  await expect(probability).toContainText("Dallas Cowboys at Philadelphia Eagles: win probability");
  // Each source apart, with what it is.
  const line = probability.locator('[data-source="sportsbook"]');
  await expect(line).toContainText("64.0%");
  await expect(line).toContainText("36.0%");
  await expect(line).toContainText("reference");
  await expect(probability.locator('[data-source="mantua_market"]')).toContainText(
    "executable on Mantua",
  );
  const model = probability.locator('[data-source="mantua_model"]');
  await expect(model).toContainText("v_adjustments");
  await expect(model).toContainText("model, not a price");
  await expect(
    probability.getByRole("img", {
      name: "Sportsbook line, vig removed: Dallas Cowboys 36.0%, Philadelphia Eagles 64.0%",
    }),
  ).toBeVisible();

  const teams = page.getByTestId("viz-team_comparison");
  await expect(teams).toHaveCount(1);
  await expect(teams.locator('[data-metric="pointsFor"]')).toContainText("27.4 pts");
  await expect(teams.locator('[data-metric="pointsFor"]')).toContainText("22.1 pts");
  await expect(teams.locator('[data-metric="pointsAgainst"]')).toContainText("lower is better");
  await expect(teams).toContainText("6-6-1, 13 games");

  const recorded = page.locator('[data-viz-id="probability_history:line:401"]');
  await expect(recorded).toContainText("5 observations, 2 shown");
  await expect(recorded).toContainText("+3.0 pp");
  // Two of five lines were sent: the join is marked partial, and no range is offered.
  await expect(recorded.locator('[data-partial="true"] polyline')).toHaveCount(1);
  await expect(recorded.getByRole("group", { name: "Time range" })).toHaveCount(0);
});

test("the slate gaps, the venues and the market history each draw once", async ({ page }) => {
  const gaps = page.getByTestId("viz-divergence");
  await expect(gaps).toHaveCount(1);
  await expect(gaps.getByTestId("viz-comparison")).toContainText("Mantua's model − reference");
  const rows = gaps.getByRole("img");
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText("+6.2 pp");
  await expect(rows.first()).toContainText("vs Mantua market");
  // Ranked by size, whichever the sign.
  await expect(rows.nth(1)).toContainText("−5.6 pp");
  await expect(rows.last()).toContainText("+1.5 pp");
  await expect(gaps).toContainText("not an edge");

  const venues = page.getByTestId("viz-venue_comparison");
  await expect(venues.locator('[data-source="polymarket"]')).toContainText("65.5%");
  // A venue without a market is said to be missing, never drawn at zero.
  const kalshi = venues.locator('[data-source="kalshi"]');
  await expect(kalshi).toContainText("unavailable");
  await expect(kalshi).toContainText("no market found");
  await expect(kalshi).not.toContainText("0.0%");

  const history = page.locator('[data-viz-id="probability_history:market:0xabc"]');
  await expect(history).toContainText("Philadelphia Eagles to win: Mantua market price");
  // Recorded prices: never called executable.
  await expect(history).toContainText("Mantua price, recorded");
  await expect(history).not.toContainText("executable on Mantua");
  // Ranges the three captures support, and no wider one.
  const ranges = history.getByRole("group", { name: "Time range" }).getByRole("button");
  await expect(ranges).toHaveText(["6H", "24H", "All"]);
  await ranges.first().click();
  await expect(ranges.first()).toHaveAttribute("aria-pressed", "true");
  await expect(history).toContainText("3 observations");
});

test("pills and prose are unchanged, and a bad read draws nothing", async ({ page }) => {
  // Six reads, six pills: the malformed and the failed one included.
  await expect(page.getByTestId("source-pill")).toHaveCount(6);
  await expect(page.getByText("Reading the matchup.")).toBeVisible();
  // analysis (3) + gaps (1) + venues (1) + history (1); nothing for the bad reads.
  await expect(page.locator("[data-viz-id]")).toHaveCount(6);
  await expect(page.getByTestId("viz-source").first()).toContainText("Source: Mantua analysis");
  // A chart sits under the pill of its own read, above the next finding.
  const y = async (loc: ReturnType<typeof page.getByTestId>) =>
    (await loc.first().boundingBox())?.y ?? Number.NaN;
  const pillY = await y(page.getByTestId("source-pill"));
  const chartY = await y(page.getByTestId("viz-matchup_probability"));
  const proseY = (await page.getByText("priced as the favourite").boundingBox())?.y ?? Number.NaN;
  expect(pillY).toBeLessThan(chartY);
  expect(chartY).toBeLessThan(proseY);
});
