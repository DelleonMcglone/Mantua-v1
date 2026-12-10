import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";
import { sseBody, type Frame } from "./fixtures-visualizations.ts";
import { RECORD_FRAMES, THIN_RECORD_FRAMES } from "./fixtures-research-models.ts";

/**
 * Task 119 — research UI P1, part 2: the forecast record's calibration
 * chart and one game's model comparison, in the Analyst chat and in the
 * signed-in Agent chat. Streams are scripted.
 */
async function askAnalyst(page: Page, frames: readonly Frame[], last: string) {
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(frames) }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("how accurate is Mantua?");
  await dock.press("Enter");
  await expect(page.getByText(last)).toBeVisible();
}

test("the forecast record draws its bands, its diagonal and both Brier scores", async ({
  page,
}) => {
  await askAnalyst(page, RECORD_FRAMES, "cannot tell Mantua from the reference price");
  const card = page.getByTestId("viz-calibration");
  await expect(card).toContainText("Mantua's forecast record (NFL)");
  await expect(card.getByTestId("viz-sample")).toContainText(
    "60 games settled, with a reference price",
  );
  // The plot: the ideal diagonal and one dot per band; the thin band is marked.
  const plot = card.getByTestId("calibration-plot");
  await expect(plot.getByTestId("calibration-diagonal")).toHaveCount(1);
  await expect(plot.locator("circle")).toHaveCount(3);
  await expect(plot.locator('circle[data-thin="true"]')).toHaveCount(1);
  await expect(plot).toHaveAttribute("aria-label", /predicted 65\.0%, happened 70\.0%, 30 games/);
  // The same numbers as a table, with the games behind each band.
  const bands = card.getByTestId("viz-bands");
  const full = bands.locator('[data-band="6000"]').getByRole("cell");
  await expect(full).toHaveText(["30", "65.0%", "70.0% (+5.0 pp)"]);
  await expect(bands.locator('[data-band="4000"]')).toContainText("thin");
  // Both scores on the same games, worded by the result's own label.
  const brier = card.getByTestId("viz-brier");
  await expect(brier).toContainText("on the same 60 games: Mantua 0.231, reference price 0.227");
  await expect(brier).toContainText("within the noise");
  await expect(brier).not.toContainText("scored better");
  await expect(card.getByTestId("viz-calibration-error")).toContainText("4.2 points");
  await expect(card.getByTestId("viz-left-out")).toHaveText(
    "Not scored: 16 games not settled yet, 4 games without a reference price.",
  );
  await expect(card.getByTestId("viz-versions")).toContainText("a1b2c3 (44 games)");
  await expect(card.getByTestId("viz-source")).toContainText("Mantua forecast ledger");
  // The read keeps its source pill, and the prose is still there.
  await expect(page.getByTestId("source-pill").filter({ hasText: "forecast record" })).toHaveCount(
    1,
  );
});

test("the model comparison opens on request and never shows a shadow number", async ({ page }) => {
  await askAnalyst(page, RECORD_FRAMES, "cannot tell Mantua from the reference price");
  const card = page.getByTestId("viz-model_comparison");
  await expect(card).toContainText("Models compared: Philadelphia Eagles to win");
  // Collapsed until asked for.
  await expect(card.locator("[data-model-role]").first()).toBeHidden();
  await card.getByText("Show or hide the models").click();
  const baseline = card.locator('[data-model-role="baseline"]');
  await expect(baseline).toContainText("Sportsbook consensus, vig removed");
  await expect(baseline).toContainText("64.0%");
  await expect(baseline.getByTestId("model-gap")).toHaveText("baseline");
  const model = card.locator('[data-model-role="score"]');
  await expect(model).toContainText("Mantua score model (v_adjustments)");
  await expect(model).toContainText("shown as the Mantua score");
  await expect(model).toContainText("version task-004+0f45");
  await expect(model).toContainText("68.0%");
  await expect(model.getByTestId("model-gap")).toHaveText("+4.0 pp");
  const blend = card.locator('[data-model-role="blend"]');
  await expect(blend).toContainText("display only");
  await expect(blend.getByTestId("model-gap")).toHaveText("+2.1 pp");
  // The shadow model is named as withheld; its number is nowhere on the page.
  await expect(card.getByTestId("model-withheld")).toContainText("shadow mode");
  await expect(page.locator("body")).not.toContainText("71.3");
  await expect(card).toContainText("no ensemble of them is served");
  await expect(card).toContainText("no uncertainty range");
  await expect(card.getByRole("button")).toHaveCount(0);
});

test("too few settled games: the counts, no plot and no verdict", async ({ page }) => {
  await askAnalyst(page, THIN_RECORD_FRAMES, "too few to judge");
  const card = page.getByTestId("viz-calibration");
  await expect(card.getByTestId("viz-insufficient")).toHaveText(
    "Too few settled games to draw a calibration chart: 12 so far, 30 needed. No conclusion can be drawn yet.",
  );
  await expect(card.getByTestId("calibration-plot")).toHaveCount(0);
  await expect(card.getByTestId("viz-bands")).toHaveCount(0);
  await expect(card.getByTestId("viz-brier")).toHaveCount(0);
  await expect(card.getByTestId("viz-left-out")).toHaveText("Not scored: 9 games not settled yet.");
});

test("the agent chat draws the same record and models", async ({ page }) => {
  await mockApi(page, { termsAccepted: true });
  await page.route("**/api/agent/portfolio**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        address: "0x0eea000000000000000000000000000000009c03",
        balances: [],
        transactions: [],
        positions: [],
      }),
    }),
  );
  await page.route("**/api/agent/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody([{ type: "session", sessionId: "s1" }, ...RECORD_FRAMES]),
    }),
  );
  await launchApp(page);
  await signIn(page);
  await page.getByText("Create / Manage Sports Agent").first().click();
  await page.getByTestId("agent-starter-prompt").first().click();
  await expect(page.getByText("cannot tell Mantua from the reference price")).toBeVisible();
  const record = page.getByTestId("viz-calibration");
  await expect(record.getByTestId("calibration-plot").locator("circle")).toHaveCount(3);
  await expect(record.getByTestId("viz-brier")).toContainText("within the noise");
  const models = page.getByTestId("viz-model_comparison");
  await models.getByText("Show or hide the models").click();
  await expect(models.locator('[data-model-role="score"]')).toContainText("68.0%");
  // The matchup card the agent already drew for an analysis is still there.
  await expect(page.getByTestId("viz-matchup_probability")).toBeVisible();
});
