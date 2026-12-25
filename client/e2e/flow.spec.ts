import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./harness.ts";
import { mockFlowApi } from "./fixtures-flow.ts";
import { PREVIEW_WITH_CHANGE } from "./fixtures-preview.ts";

/**
 * Task 033 — the connected flow, end to end: the Sunday slate from an
 * opportunity link to a confirmed paper order and its monitoring, a
 * no-trade week resumed later from the decision list, and chat advancing
 * the same decision. The operator key is typed once, nothing else is
 * re-entered, and every view loads within the targets.
 */
async function start(page: Page, url: string, call?: string) {
  await mockApi(page);
  const server = await mockFlowApi(page, call ? { call } : {});
  await page.goto(url);
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Continue" }).click();
  return server;
}
const timeline = (page: Page) => page.getByRole("list", { name: "Timeline" });
async function stepTo(page: Page, label: RegExp, summary: string) {
  const t0 = Date.now();
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: label }).click();
  await expect(timeline(page)).toContainText(summary);
  return Date.now() - t0;
}

test("Sunday slate: from an opportunity to a paper order and monitoring, typing the key once", async ({
  page,
}) => {
  const server = await start(page, "/ops/flow");
  // the slate view: any opportunity opens its decision in one action, game, contract and side carried
  await page.getByRole("button", { name: "Load the slate" }).click();
  await page.getByRole("button", { name: "Wait: 2026_13_NYJ_MIA · tok-mia · yes" }).click();
  await expect(page.getByText("paper account · opened from opportunity")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "2026_13_NYJ_MIA · tok-mia · yes" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Next: Research findings", exact: true }),
  ).toBeVisible();
  const ms = [
    await stepTo(page, /Research findings/, "2 findings read"),
    await stepTo(page, /Mantua vs market/, "market consensus 0.41"),
    await stepTo(page, /Mantua's call/, "Mantua's call: Wait"),
    await stepTo(page, /Thesis/, "thesis version 1"),
    await stepTo(page, /Scenarios/, "6 scenarios run"),
    await stepTo(page, /Trade preview/, "maximum loss $4.20"),
  ];
  // nothing about a portfolio change or simulated routing when the server sends none
  await expect(page.getByText(/portfolio change/i)).toHaveCount(0);
  // the preview opens in place with the page's key: nothing typed again
  const preview = page.getByRole("region", { name: "Trade preview" });
  await expect(preview).toBeVisible();
  await expect(page.getByLabel("Operator key")).toHaveCount(0);
  await preview.getByRole("checkbox").check();
  await preview.getByRole("button", { name: "Confirm paper order" }).click();
  await expect(preview.getByRole("status")).toContainText("Paper order placed — order po-e2e-1");
  await expect(timeline(page)).toContainText("paper order po-e2e-1 placed");
  await expect(page.getByText(/simulated routing/i)).toHaveCount(0);
  await expect(page.getByText("Position: 10 at 0.42")).toBeVisible();
  await page.getByRole("group", { name: "Steps" }).getByRole("button", { name: "Monitor" }).click();
  const monitor = page.getByRole("region", { name: "Monitoring" });
  await expect(monitor).toContainText("Mantua's call and wait");
  await expect(monitor).toContainText("Read in 42 ms.");
  expect(server.confirms).toBe(1);
  expect(new Set(server.auth)).toEqual(new Set(["Bearer ops-key-e2e"]));
  for (const m of ms) expect(m).toBeLessThan(3_000);
});

test("no-trade week: Pass, watch the game, resume later from the decision list", async ({
  page,
}) => {
  const server = await start(
    page,
    "/ops/flow?game=2026_13_BUF_KC&contract=tok-kc&origin=slate",
    "Pass",
  );
  await stepTo(page, /Research findings/, "2 findings read");
  await stepTo(page, /Mantua's call/, "Mantua's call: Pass");
  await page.getByRole("button", { name: "Watch this game" }).click();
  await expect(page.getByRole("complementary", { name: "Decisions" })).toContainText(
    "2026_13_BUF_KC — call none recorded, 0 events",
  );
  // a later session: the decision list resumes it with its timeline and next step intact
  await page.goto("/ops/flow");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Continue" }).click();
  const t0 = Date.now();
  await page
    .getByRole("button", { name: /2026_13_BUF_KC · tok-kc — open, next: Mantua vs market/ })
    .click();
  await expect(timeline(page)).toContainText("Mantua's call: Pass");
  expect(Date.now() - t0).toBeLessThan(2_500);
  await expect(page.getByRole("list", { name: "Previews" })).toHaveCount(0);
  expect(server.confirms).toBe(0);
  expect(server.views).toHaveLength(1);
});

test("chat advances the same decision; its link opens the decision in place", async ({ page }) => {
  const server = await start(page, "/ops/flow?game=2026_13_NYJ_MIA&contract=tok-mia&origin=alert");
  await page.getByLabel("Your question about this decision").fill("Run the scenarios");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.getByRole("region", { name: "Chat" })).toContainText("6 scenarios run");
  await expect(timeline(page).locator("[data-kind='scenarios']")).toContainText("in chat");
  await page.getByRole("button", { name: "Open the decision" }).click();
  await expect(page).toHaveURL(/\/ops\/flow/);
  await expect(timeline(page)).toContainText("6 scenarios run");
  expect(server.views).toHaveLength(1);
});

test("a step that needs a contract says so; there is no live option", async ({ page }) => {
  await start(page, "/ops/flow?game=2026_13_NYJ_MIA&origin=slate");
  await page
    .getByRole("group", { name: "Steps" })
    .getByRole("button", { name: /Thesis/ })
    .click();
  await expect(page.getByRole("alert")).toContainText("choose a contract on this game first");
  await page.getByLabel(/Contract on this game/).fill("tok-mia");
  await stepTo(page, /Thesis/, "thesis version 1");
  await expect(page.getByRole("button", { name: /live/i })).toHaveCount(0);
  await expect(page.getByText("Paper trading only.")).toBeVisible();
});

test("the open preview's portfolio change is repeated beside the decision, until it is ordered", async ({
  page,
}) => {
  await mockApi(page);
  await mockFlowApi(page, { preview: PREVIEW_WITH_CHANGE });
  await page.goto("/ops/flow?game=2026_13_NYJ_MIA&contract=tok-mia&origin=slate");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Continue" }).click();
  await stepTo(page, /Trade preview/, "maximum loss $4.20");
  const beside = page.getByRole("region", { name: "Portfolio change for this decision" });
  await expect(beside).toContainText(
    "Loss if every game goes wrong: $106.77 with this trade, $102.50 now, $102.50 with no action",
  );
  await expect(beside).toContainText("Bad-week loss: not available with this trade");
  const preview = page.getByRole("region", { name: "Trade preview" });
  await expect(preview.getByRole("table")).toBeVisible();
  await preview.getByRole("checkbox").check();
  await preview.getByRole("button", { name: "Confirm paper order" }).click();
  await expect(preview.getByRole("status")).toContainText("Paper order placed");
  await expect(beside).toHaveCount(0);
  await expect(preview.getByRole("table")).toHaveCount(0);
});

test("at 320 pixels a 77-digit id in the change beside the decision does not widen the page", async ({
  page,
}) => {
  const reason = "33193416609807348914020890528476357999280954853989523034311916330963230393562";
  await mockApi(page);
  await mockFlowApi(page, {
    preview: {
      ...PREVIEW_WITH_CHANGE,
      portfolioChange: { status: "unavailable", asOf: 1, optimizer: null, reason },
    },
  });
  await page.goto("/ops/flow?game=2026_13_NYJ_MIA&contract=tok-mia&origin=slate");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Continue" }).click();
  await stepTo(page, /Trade preview/, "maximum loss $4.20");
  const beside = page.getByRole("region", { name: "Portfolio change for this decision" });
  await expect(beside).toContainText(reason);
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await beside.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("the open preview offers its simulated routing once ordered, and only when the server does", async ({
  page,
}) => {
  await mockApi(page);
  await mockFlowApi(page, { routing: true });
  await page.goto("/ops/flow?game=2026_13_NYJ_MIA&contract=tok-mia&origin=slate");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Continue" }).click();
  await stepTo(page, /Trade preview/, "maximum loss $4.20");
  const preview = page.getByRole("region", { name: "Trade preview" });
  const panel = preview.getByRole("region", { name: "Simulated routing" });
  await expect(preview.getByRole("checkbox")).toBeVisible();
  await expect(panel).toHaveCount(0);
  await preview.getByRole("checkbox").check();
  await preview.getByRole("button", { name: "Confirm paper order" }).click();
  await panel.getByRole("button", { name: "Run simulated routing" }).click();
  await expect(panel).toContainText("Simulation: partly filled");
  for (const r of await panel.locator("[data-sim-row]").allInnerTexts())
    expect(r).toMatch(/^Simulation: /);
});
