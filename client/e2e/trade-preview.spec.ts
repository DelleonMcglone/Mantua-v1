import { expect, test, type Page } from "@playwright/test";
import { mockApi } from "./harness.ts";
import { mockPreviewApi, PREVIEW } from "./fixtures-preview.ts";

/**
 * Task 028 — the trade preview screen: the sections in order with the
 * non-Actionable call above them, every number labelled for a screen
 * reader with its source, warnings in words, a keyboard path to the
 * confirmation, the Pass acknowledgement, the confirmation restating the
 * order, an edit refreshing the preview, and no urgency or live option.
 */
async function open(page: Page) {
  await mockApi(page);
  const api = await mockPreviewApi(page);
  await page.goto("/ops/preview");
  await page.getByLabel("Operator key").fill("ops-key-e2e");
  await page.getByLabel("Contract (token id)").fill("tok-mia");
  await page.getByLabel("Paper account").fill("paper-a");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("heading", { name: "1. What you're buying" })).toBeVisible();
  return api;
}

test("the sections come in order, with the call that is not Actionable shown first", async ({
  page,
}) => {
  await open(page);
  const headings = await page.locator("section[data-section] h2").allTextContents();
  expect(headings).toEqual(PREVIEW.sections.map((s, k) => `${String(k + 1)}. ${s.title}`));
  const note = page.getByRole("note", { name: "Mantua's call" });
  await expect(note).toContainText("Pass, not Actionable");
  const notePos = await note.boundingBox();
  const firstPos = await page.locator("section[data-section='what']").boundingBox();
  expect(notePos && firstPos && notePos.y < firstPos.y).toBe(true);
});

test("every number has a screen-reader label with its source, and warnings are words", async ({
  page,
}) => {
  await open(page);
  const labels = await page
    .locator("[data-number]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? ""));
  expect(labels.length).toBe(PREVIEW.sections.flatMap((s) => s.numbers).length);
  for (const l of labels) expect(l).toMatch(/^.+: .+\. Source: Task/);
  await expect(
    page.locator("section[data-section='money'] [data-number='max_loss']"),
  ).toHaveAttribute("aria-label", "Maximum loss: $4.27. Source: Task 018.");
  await expect(page.getByText("Warning:").first()).toBeVisible();
  for (const name of ["What you're buying", "Money at risk", "Expected value", "Portfolio impact"])
    await expect(page.getByRole("region", { name: new RegExp(name) })).toBeVisible();
});

test("the keyboard reaches the Pass acknowledgement and the confirmation, which restates the order", async ({
  page,
}) => {
  const api = await open(page);
  await expect(page.getByRole("list", { name: "The order you are confirming" })).toContainText(
    "Maximum loss: $4.27",
  );
  const confirm = page.getByRole("button", { name: "Confirm paper order" });
  await expect(confirm).toBeDisabled();
  const ack = page.getByRole("checkbox");
  await ack.focus();
  await page.keyboard.press("Space");
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Paper order placed — order 12");
  const sent = api.sent.find((x) => x.path.endsWith("/confirm"));
  expect(sent?.body).toEqual({ ...PREVIEW.confirm, acknowledgePass: true });
  expect(sent?.auth).toBe("Bearer ops-key-e2e");
});

test("changing the size refreshes the preview and lists what changed", async ({ page }) => {
  await open(page);
  await page.getByLabel("Size (contracts)", { exact: true }).fill("8");
  await page.getByRole("button", { name: "Update the preview" }).click();
  await expect(
    page.getByRole("region", { name: "What changed since the last preview" }),
  ).toContainText("Your size: 10 → 8");
});

test("no urgency, no countdown, no live option", async ({ page }) => {
  await open(page);
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/hurry|act now|seconds left|limited time|live trading|trade live/i);
  expect(text).toMatch(/valid until \d\d:\d\d:\d\d UTC/);
  await expect(page.getByRole("option", { name: /live/i })).toHaveCount(0);
});
