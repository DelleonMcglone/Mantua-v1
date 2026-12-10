import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";
import { LIVE_FRAMES, PORTFOLIO_FRAMES, sseBody } from "./fixtures-visualizations.ts";

/**
 * Task 118 — research UI P1, part 1: the live scoreboard and the
 * expected-value calculator in the Analyst chat, and portfolio exposure in
 * the signed-in Agent chat. Streams are scripted.
 */
async function askAnalyst(page: Page) {
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({ status: 200, contentType: "text/event-stream", body: sseBody(LIVE_FRAMES) }),
  );
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill("how is the Seahawks game going?");
  await dock.press("Enter");
  await expect(page.getByText("turned it over three times")).toBeVisible();
}

test("a live game draws its scoreboard, quarters and box score with their time", async ({
  page,
}) => {
  await askAnalyst(page);
  const board = page.locator('[data-viz-id^="live_game:state:501"]');
  await expect(board).toContainText("in play");
  await expect(board.getByTestId("viz-game-clock")).toHaveText("Q3 · 7:01 · ball: SEA");
  await expect(board.getByTestId("viz-score")).toContainText("Seattle Seahawks21");
  await expect(board.locator('[data-box="turnovers"]')).toContainText("Turnovers30");
  // The score's own time (its last poll), and the box score's apart from it.
  await expect(board.getByTestId("viz-source")).toContainText("as of");
  await expect(board.getByTestId("viz-box")).toContainText("Box score, whole game so far, as of");

  const quarters = page.locator('[data-viz-id^="live_game:quarters:501"]');
  await expect(quarters.getByRole("columnheader", { name: "Q3 now" })).toBeVisible();
  await expect(quarters.getByRole("row", { name: /Dallas Cowboys/ })).toContainText("370");
  // The box score is drawn once: the scoreboard has it, the quarters do not repeat it.
  await expect(quarters.getByTestId("viz-box")).toHaveCount(0);
  // No probability sits in a live scoreboard.
  await expect(board).not.toContainText("%");
});

test("the calculator starts from the analysis, recomputes on input and places nothing", async ({
  page,
}) => {
  await askAnalyst(page);
  const calc = page.getByTestId("viz-ev_simulator");
  // Collapsed until asked for.
  await expect(calc.getByTestId("ev-result")).toBeHidden();
  await calc.getByText("Open or close the calculator").click();
  const result = calc.getByTestId("ev-result");
  // Seeded: the open pool's 62¢ and the served model's 68%, 100 contracts.
  await expect(calc.getByLabel(/Price/)).toHaveValue("62");
  await expect(calc.getByLabel(/Probability/)).toHaveValue("68");
  await expect(calc).toContainText("price: executable on Mantua");
  await expect(calc).toContainText("probability: model estimate");
  await expect(result).toContainText("Cost$62.00");
  await expect(result).toContainText("Gross expected profit+$6.00");
  // The specification's fixture, typed in: 64¢, 68%, 100 contracts.
  await calc.getByLabel(/Price/).fill("64");
  await expect(result).toContainText("Cost$64.00");
  await expect(result).toContainText("Gross expected profit+$4.00");
  await expect(result).toContainText("Expected return+6.3%");
  await expect(calc).toContainText("price: your input");
  // Out of range: no figures, and it says why.
  await calc.getByLabel(/Probability/).fill("140");
  await expect(calc.getByTestId("ev-needs-input")).toHaveText(
    "Enter a probability from 0% to 100%.",
  );
  await expect(result).toHaveCount(0);
  // A calculator, not an order form.
  await expect(calc.getByRole("button")).toHaveCount(0);
  await expect(calc).toContainText("places no order");
});

test("the agent's portfolio draws real and simulated positions apart", async ({ page }) => {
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
      body: sseBody(PORTFOLIO_FRAMES),
    }),
  );
  await launchApp(page);
  await signIn(page);
  await page.getByText("Create / Manage Sports Agent").first().click();
  await page.getByTestId("agent-starter-prompt").first().click();
  await expect(page.getByText("Most of the real money is on the Eagles.")).toBeVisible();

  const real = page.locator('[data-viz-id^="portfolio_exposure:real"]');
  await expect(real).toContainText("real money");
  await expect(real.getByTestId("viz-total")).toHaveText("$40.00 in priced open positions");
  await expect(real.locator('[data-position="0xa:yes"]')).toContainText("$30.00 · 75%");
  await expect(real.locator('[data-position="0xc:yes"]')).toContainText("unpriced");
  await expect(real.getByTestId("viz-concentration")).toContainText(
    "Largest position: Philadelphia Eagles to win, 75% of the total",
  );
  await expect(real.getByTestId("viz-concentration")).toContainText("1 position has no price");

  const paper = page.locator('[data-viz-id^="portfolio_exposure:paper"]');
  await expect(paper).toContainText("simulated");
  await expect(paper).toContainText("no USDC moved");
  // Only the open simulated position; the settled one is not exposure.
  await expect(paper.locator("[data-position]")).toHaveCount(1);
  await expect(paper).not.toContainText("Miami Dolphins");
  // The existing cards are still there.
  await expect(page.getByTestId("paper-portfolio-card")).toBeVisible();
});
