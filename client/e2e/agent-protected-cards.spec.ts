import { expect, test, type Page } from "@playwright/test";
import {
  BASKET,
  BASKET_FILLS,
  COMBO_PREVIEW_ID,
  EXIT_PREVIEW,
  PART_CARDS,
} from "../src/features/analyze/facts/agent-fixtures.ts";
import { AGENT_FACT_CARDS, agentFrames, flag, scriptAgent } from "./fixtures-agent-cards.ts";
import { factCard, pageOverflow } from "./fixtures-fact-cards.ts";
import { read } from "./fixtures-visualizations.ts";
import { launchApp, mockApi, openAgentChat, sendAgentPrompt, signIn } from "./harness.ts";

/**
 * The Sports Agent on the protected loop: a result the model did not read
 * (`display: "card"`) is on the page in full, and without that flag the
 * chat is what it was. The stream is scripted.
 */
async function open(page: Page, frames = agentFrames(true)) {
  await mockApi(page, { termsAccepted: true });
  const sent = await scriptAgent(page, frames);
  await launchApp(page);
  await signIn(page);
  await openAgentChat(page);
  await sendAgentPrompt(page);
  return sent;
}

test("every flagged result is drawn, by name and without ids", async ({ page }) => {
  await open(page);
  await expect(page.getByText("Each result is shown above.")).toBeVisible();
  await expect(page.getByTestId("fact-card")).toHaveCount(AGENT_FACT_CARDS);
  await expect(page.getByTestId("fact-unreadable")).toHaveCount(1);
  await expect(page.getByTestId("unreadable-result")).toHaveCount(0);

  await expect(factCard(page, "Market price: Harbor Gulls to beat Mesa Foxes")).toContainText(
    "60.0%",
  );
  await expect(factCard(page, "Your exits")).toContainText("Harbor Gulls to beat Mesa Foxes");
  await expect(factCard(page, "Harbor Gulls and Mesa Foxes, 2026 season")).toContainText(
    "licensed under CC BY 4.0",
  );
  const details = page.getByTestId("card-detail");
  await expect(details.filter({ hasText: "Preview valid until" })).toContainText(
    "Mesa Foxes at Harbor Gulls",
  );
  await expect(
    details.filter({ hasText: "0x00000000000000000000000000000000000000aa" }),
  ).toContainText("5 USDC");
  await expect(details.filter({ hasText: "1 position has no price now" })).toContainText(
    "Mesa Foxes to win",
  );
  await expect(page.getByTestId("paper-trade-card")).toContainText("over your paper limit");
  await expect(page.locator("body")).not.toContainText(/40170050|0xfeed|evt-row|send to=/);
  expect(await pageOverflow(page)).toBe(0);
});

test("Confirm on the combo confirms that combo", async ({ page }) => {
  const sent = await open(page);
  const combo = factCard(page, "Combo: 2 legs");
  await expect(combo).toContainText("River Hawks to beat Stone Bears");
  await expect(combo).toContainText("$31.25");
  await combo.getByRole("button", { name: "Confirm combo" }).click();
  await expect(factCard(page, "Combo placed").last()).toContainText("31.25");
  await expect(factCard(page, "Combo placed").last()).toContainText("Stone Bears");
  expect(sent.at(-1)).toMatchObject({ message: "confirm", confirmPreviewId: COMBO_PREVIEW_ID });
  // The preview is history now: it keeps its rows and loses its button.
  await expect(page.getByRole("button", { name: "Confirm combo" })).toHaveCount(0);
});

test("without the flag no fact card or detail is drawn", async ({ page }) => {
  await open(page, agentFrames(false));
  await expect(page.getByText("Each result is shown above.")).toBeVisible();
  await expect(page.getByTestId("fact-card")).toHaveCount(0);
  await expect(page.getByTestId("card-detail")).toHaveCount(0);
  await expect(page.getByTestId("fact-unreadable")).toHaveCount(0);
  await expect(page.getByText("send to=0x")).toBeVisible();
});

test("results that arrive out of order land on their own step, and a miss says so", async ({
  page,
}) => {
  const [startA, resultA] = read("a", "get_market_price", {
    status: "ok",
    outcomeIndex: 0,
    impliedProbabilityBps: 6000,
  });
  const [startB] = read("b", "get_game", {});
  await open(page, [
    startA,
    startB,
    {
      type: "tool_result",
      id: "b",
      tool: "get_game",
      ok: false,
      error: "No game was found.",
      display: "card",
    },
    { ...resultA, display: "card" },
    { type: "text", delta: "Done reading." },
    { type: "done" },
  ]);
  await expect(factCard(page, "Market price: The home side to win")).toContainText("60.0%");
  await expect(page.getByTestId("source-error")).toHaveText("No game was found.");
});

const previews = [
  ["mantua_simulate_trade", PART_CARDS.mantua_simulate_trade],
  ["mantua_simulate_basket", BASKET],
  ["mantua_preview_action", EXIT_PREVIEW],
] as const;

test("a chat that starts with a preview names its side, game and start above Confirm", async ({
  page,
}) => {
  const sent = await open(page, [
    ...previews.flatMap(([tool, data], i) => read(`p${String(i)}`, tool, data).map(flag)),
    { type: "done" },
  ]);
  await expect(page.getByText("Preview · Buy $10.00 of Mesa Foxes YES")).toBeVisible();
  const game = "Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET";
  const details = page.getByTestId("card-detail");
  await expect(details.nth(0)).toContainText(game);
  const basket = page.getByTestId("basket-preview");
  await expect(basket).toContainText("Mesa Foxes to beat Harbor Gulls, Thu, Dec 10, 8:15 PM ET");
  await expect(basket).toContainText("Draw, Harbor Gulls v Mesa Foxes");
  await expect(basket).toContainText("$10.123456");
  await expect(basket).not.toContainText("Stone Bears");
  await expect(details.nth(2)).toContainText(game);
  await expect(details.nth(2)).toContainText("$1,000.00");
  await expect(page.getByTestId("confirm-refused")).toHaveCount(0);
  await basket.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => sent.at(-1)?.confirmPreviewId).toBe(BASKET.previewId);
});

test("a preview the server could not name has no Confirm", async ({ page }) => {
  await open(page, [
    ...previews.flatMap(([tool, data], i) =>
      read(`p${String(i)}`, tool, data).map((f) => ({ ...flag(f), named: [] })),
    ),
    { type: "done" },
  ]);
  await expect(page.getByTestId("confirm-refused")).toHaveCount(3);
  await expect(page.getByRole("button", { name: /^(Confirm|Approve)/ })).toHaveCount(0);
});

test("an action without an answer is not called failed, and is not offered again", async ({
  page,
}) => {
  const [start] = read("e", "mantua_execute_combo", {});
  await open(page, [
    ...read("b", "mantua_execute_basket", BASKET_FILLS).map(flag),
    start,
    flag({
      type: "tool_result",
      id: "e",
      tool: "mantua_execute_combo",
      ok: false,
      error: "This was sent but is not confirmed yet. Look at your portfolio and activity.",
      outcomeUnknown: true,
    }),
    { type: "error", message: "The agent stopped before it could answer." },
    { type: "done" },
  ]);
  const banner = page.getByRole("alert").filter({ hasText: "Not confirmed yet" });
  await expect(banner).toContainText("Mesa Foxes at Harbor Gulls, Thu, Dec 10, 8:15 PM ET");
  const fills = page.getByTestId("basket-fills");
  await expect(fills).toContainText("1 of 2 legs filled, 1 not confirmed yet");
  await expect(fills).toContainText(
    "$0.00 stays in your agent wallet. $5.00 is not confirmed yet.",
  );
  await expect(fills).not.toContainText(/failed/i);
  await expect(page.getByText("The agent stopped before it could answer.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/mantua_|combo failed/);
});
