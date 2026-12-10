import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi } from "./harness.ts";
import { ANALYSIS, read, sseBody, type Frame } from "./fixtures-visualizations.ts";

/**
 * Task 120 — research UI P2, part 1: the reader's question orders the
 * charts of a turn, and each chart offers follow-up prompts once the
 * reply has finished. The analyst stream is scripted.
 */
const FRAMES: Frame[] = [
  { type: "text", delta: "Reading the matchup. " },
  ...read("a1", "mantua_analyze_market", ANALYSIS),
  { type: "text", delta: "The line has moved three points toward the Eagles." },
  { type: "done" },
];

async function ask(page: Page, question: string, bodies: string[] = [sseBody(FRAMES)]) {
  const asked: string[] = [];
  await mockApi(page);
  await page.route("**/api/analyze/chat", async (route) => {
    const body = route.request().postDataJSON() as { message: string };
    asked.push(body.message);
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: bodies[Math.min(asked.length, bodies.length) - 1] ?? "",
    });
  });
  await launchApp(page);
  const dock = page.getByRole("textbox", { name: /ask mantua/i });
  await dock.fill(question);
  await dock.press("Enter");
  await expect(page.getByText("three points toward the Eagles").first()).toBeVisible();
  return asked;
}

const kinds = (page: Page) =>
  page
    .locator("[data-viz-id]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));

test("a question with no subject draws the charts in their usual order", async ({ page }) => {
  await ask(page, "analyze the Eagles and Cowboys");
  expect(await kinds(page)).toEqual([
    "viz-matchup_probability",
    "viz-team_comparison",
    "viz-probability_history",
    "viz-ev_simulator",
  ]);
  // The calculator stays collapsed until asked for.
  await expect(page.getByTestId("ev-result")).toBeHidden();
});

test("a question about the line draws the line's history first", async ({ page }) => {
  await ask(page, "how has the line moved on the Eagles?");
  expect(await kinds(page)).toEqual([
    "viz-probability_history",
    "viz-matchup_probability",
    "viz-team_comparison",
    "viz-ev_simulator",
  ]);
});

test("a question about expected value opens the calculator, which still places nothing", async ({
  page,
}) => {
  await ask(page, "what is the expected value on the Eagles?");
  const calc = page.getByTestId("viz-ev_simulator");
  await expect(calc.getByTestId("ev-result")).toBeVisible();
  await expect(calc.getByRole("button")).toHaveCount(0);
  // It can still be closed.
  await calc.getByText("Open or close the calculator").click();
  await expect(calc.getByTestId("ev-result")).toBeHidden();
});

test("a chart's prompt asks its question like typing it, and only the latest reply offers any", async ({
  page,
}) => {
  const asked = await ask(page, "analyze the Eagles and Cowboys");
  const chips = page.getByTestId("chart-follow-ups").getByRole("button");
  // Three in the turn: two from the probability chart, one from the records.
  await expect(chips).toHaveCount(3);
  // A screen reader hears the label first, then the whole question.
  const line = page.getByRole("button", {
    name: "How has the line moved?. Asks: How has the line moved for Dallas Cowboys at Philadelphia Eagles?",
  });
  await expect(line).toHaveText("How has the line moved?");
  await line.click();
  await expect
    .poll(() => asked)
    .toEqual([
      "analyze the Eagles and Cowboys",
      "How has the line moved for Dallas Cowboys at Philadelphia Eagles?",
    ]);
  // The question appears in the thread as the reader's own.
  await expect(
    page.getByText("How has the line moved for Dallas Cowboys at Philadelphia Eagles?"),
  ).toBeVisible();
  // Two replies now; only the latest offers prompts (three, not six), and not the one just asked.
  await expect(page.locator('[data-testid="viz-matchup_probability"]')).toHaveCount(2);
  await expect(page.getByTestId("chart-follow-ups")).toHaveCount(1);
  await expect(chips).toHaveCount(3);
  await expect(page.getByRole("button", { name: /^How has the line moved/ })).toHaveCount(0);
  // The prompts close the reply: nothing of it is drawn below them.
  const below = await page
    .getByTestId("chart-follow-ups")
    .evaluate((el) => el.nextElementSibling === null);
  expect(below).toBe(true);
});

test("no prompt is offered after a reply fails", async ({ page }) => {
  const failed: Frame[] = [
    ...read("a1", "mantua_analyze_market", ANALYSIS),
    { type: "text", delta: "The line has moved three points toward the Eagles." },
    { type: "error", message: "The analyst stopped early." },
  ];
  await ask(page, "analyze the Eagles and Cowboys", [sseBody(failed)]);
  await expect(page.getByText("The analyst stopped early.")).toBeVisible();
  await expect(page.locator("[data-viz-id]")).toHaveCount(4);
  await expect(page.getByTestId("chart-follow-ups")).toHaveCount(0);
});
