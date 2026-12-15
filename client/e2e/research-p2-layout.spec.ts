import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, openAsk } from "./harness.ts";
import { ANALYSIS, inReadingOrder, read, sseBody } from "./fixtures-visualizations.ts";

/**
 * Task 121 — research UI P2, part 2: two small charts of one read share
 * a row when the chat is wide enough, wide charts keep the full width,
 * and the reading order never changes. The analyst stream is scripted.
 */
async function analysis(page: Page, width: number, maximized = false) {
  await page.setViewportSize({ width, height: 900 });
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sseBody([
        ...read("a1", "mantua_analyze_market", ANALYSIS),
        { type: "text", delta: "The Eagles are the favourite." },
        { type: "done" },
      ]),
    }),
  );
  await launchApp(page);
  const dock = await openAsk(page);
  // The panel is 440 px wide until it is maximized.
  if (maximized) await page.getByTestId("ask-maximize").click();
  await dock.fill("analyze the Eagles and Cowboys");
  await dock.press("Enter");
  await expect(page.getByText("The Eagles are the favourite.")).toBeVisible();
  // One read of every box, so a scroll in progress cannot come between them.
  const boxes = await page.evaluate(() => {
    const box = (testId: string) => {
      const r = document.querySelector(`[data-testid="${testId}"]`)?.getBoundingClientRect();
      if (!r) throw new Error(`${testId} is not drawn`);
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return {
      probability: box("viz-matchup_probability"),
      teams: box("viz-team_comparison"),
      history: box("viz-probability_history"),
      step: box("step-visualizations"),
    };
  });
  return boxes;
}

test("on a maximized panel the probability bars and the team comparison share a row", async ({
  page,
}) => {
  const { probability, teams, history, step } = await analysis(page, 1440, true);
  // Side by side: same top, same height, the comparison to the right.
  expect(Math.abs(probability.y - teams.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(probability.height - teams.height)).toBeLessThanOrEqual(1);
  expect(teams.x).toBeGreaterThanOrEqual(probability.x + probability.width);
  expect(teams.x + teams.width).toBeLessThanOrEqual(step.x + step.width + 1);
  // The line history has a time axis: full width, under both.
  expect(history.y).toBeGreaterThanOrEqual(probability.y + probability.height);
  expect(Math.abs(history.width - step.width)).toBeLessThanOrEqual(1);
  // The page still reads in the registry's order.
  expect(
    await inReadingOrder(
      page.getByTestId("viz-matchup_probability"),
      page.getByTestId("viz-team_comparison"),
      page.getByTestId("viz-probability_history"),
      page.getByTestId("viz-ev_simulator"),
    ),
  ).toBe(true);
  await expect(page.getByTestId("viz-row")).toHaveCount(1);
  await expect(page.locator("[data-viz-id]")).toHaveCount(4);
});

test("on the panel at its usual width the same charts stack, each at full width", async ({
  page,
}) => {
  const { probability, teams, step } = await analysis(page, 1440);
  expect(teams.y).toBeGreaterThanOrEqual(probability.y + probability.height);
  expect(Math.abs(probability.width - step.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(teams.width - step.width)).toBeLessThanOrEqual(1);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
