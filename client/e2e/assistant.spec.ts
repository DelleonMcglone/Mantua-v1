import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./harness.ts";
import { mockAssistantApi } from "./fixtures-assistant.ts";

/**
 * Task 032 — the assistant page: answers with their sources, the operator
 * key as the bearer token, a preview handed to the preview screen's
 * confirmation step (nothing placed from chat), refusals and the data
 * table labeled, a conversation resumed, and no live option.
 */
async function ask(page: Page, q: string) {
  await page.getByLabel("Your question").fill(q);
  await page.getByRole("button", { name: "Ask" }).click();
}
async function open(page: Page) {
  await mockApi(page);
  const seen = await mockAssistantApi(page);
  await page.goto("/ops/assistant");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  return seen;
}

test("an answer shows with its sources: every tool call and result id", async ({ page }) => {
  const seen = await open(page);
  await ask(page, "Analyze today's NFL slate and find the strongest opportunities");
  await expect(page.getByRole("list", { name: "Conversation" })).toContainText(
    "Mantua's call on Jets at Dolphins is Wait",
  );
  await page.getByText("Sources (2)").click();
  await expect(
    page.getByText('R2 · assess_contract {"contractId":"tok-mia","side":"yes"}'),
  ).toBeVisible();
  await expect(page.getByText("Conversation AC-e2e")).toBeVisible();
  expect(seen.auth[0]).toBe("Bearer ops-key-e2e");
});

test("a preview from chat opens in the preview screen, where the paper order is confirmed", async ({
  page,
}) => {
  const seen = await open(page);
  await ask(page, "Create a preview for 10 contracts on the Dolphins");
  await page.getByRole("link", { name: "Open the trade preview to review and confirm" }).click();
  await expect(page).toHaveURL(/\/ops\/preview\?id=pv-e2e-1$/);
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByRole("button", { name: "Open preview pv-e2e-1" }).click();
  await expect(page.getByRole("button", { name: "Confirm paper order" })).toBeVisible();
  expect(seen.confirms).toBe(0);
});

test("refusals and the plain data table say what they are", async ({ page }) => {
  await open(page);
  await ask(page, "Place a live trade on the Dolphins");
  await expect(page.locator("[data-mode='refusal']")).toContainText("Live trading isn't available");
  await expect(page.getByText("Not something the assistant can do.")).toBeVisible();
  await ask(page, "What's my P&L?");
  await expect(
    page.getByText(
      "The answer could not be checked, so the data is shown as the tools returned it.",
    ),
  ).toBeVisible();
});

test("a conversation resumes by its id; there is no live option on the page", async ({ page }) => {
  await open(page);
  await page.getByLabel("Resume a conversation (id)").fill("AC-e2e");
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByRole("list", { name: "Conversation" })).toContainText("What's the call?");
  await expect(page.getByRole("button", { name: /live/i })).toHaveCount(0);
  await expect(page.getByText("Paper trading only: there is no live trading.")).toBeVisible();
});

test("figures the model did not read are drawn as tables under the answer", async ({ page }) => {
  await open(page);
  await ask(page, "Show me the figures for this week");
  const block = page.getByRole("region", { name: "Figures behind this answer" });
  await expect(block.getByRole("heading", { name: "Figures behind this answer" })).toBeVisible();
  await expect(block).toContainText("Shown by Mantua. The AI model did not read these.");
  await expect(block.getByRole("table", { name: "pnl (R1): positions" })).toContainText(
    "Harbor Gulls to win",
  );
  // An answer without them has no such block.
  await ask(page, "Analyze today's slate");
  await expect(page.getByText("Mantua's call on Jets at Dolphins")).toBeVisible();
  await expect(block).toHaveCount(1);
});
