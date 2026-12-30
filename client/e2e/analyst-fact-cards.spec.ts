import { expect, test, type Page } from "@playwright/test";
import {
  CARD_COUNT,
  CLOSING,
  factCard,
  frames,
  mockChat,
  pageOverflow,
} from "./fixtures-fact-cards.ts";
import { launchApp, mockApi, openAsk } from "./harness.ts";

/**
 * A tool result with `display: "card"` is shown in full on the page, since
 * the model did not read it; without the flag the reply is as before.
 */
async function ask(page: Page, carded: boolean): Promise<string[]> {
  await mockApi(page);
  const asked = await mockChat(page, frames(carded));
  await launchApp(page);
  const dock = await openAsk(page);
  await dock.fill("tell me about the Gulls and the Eagles");
  await dock.press("Enter");
  await expect(page.getByText(CLOSING)).toBeVisible();
  return asked;
}

test("every read shows its figures beside its pill", async ({ page }) => {
  await ask(page, true);
  await expect(page.getByTestId("fact-card")).toHaveCount(CARD_COUNT);
  await expect(page.getByTestId("agent-result-card")).toHaveCount(4);

  const schedule = factCard(page, "NFL schedule");
  await expect(schedule.getByRole("row", { name: /Mesa Foxes Harbor Gulls/ })).toContainText(
    "Thu, Dec 10, 8:15 PM",
  );
  await expect(schedule.getByRole("columnheader", { name: "Away" })).toBeVisible();
  await expect(factCard(page, "Mantua's estimate against the price")).toContainText("64.8%");
  await expect(factCard(page, /^Latest results$/)).toContainText("Did you mean: Harbor Gulls?");
  // Feed text is text: a tag in it is not markup.
  const plays = factCard(page, /: plays$/);
  await plays.locator("summary", { hasText: "Plays, latest first" }).click();
  await expect(plays.getByText("Pass complete for 12 yards <b>to</b> the 40")).toBeVisible();
  // A result that cannot be read says so, once.
  await expect(page.getByTestId("fact-unreadable")).toHaveCount(1);
  await expect(page.getByTestId("fact-unreadable")).toHaveText(
    "Mantua could not show this result.",
  );
  await expect(page.getByText(/sr:match|0xfeed|nfl:/)).toHaveCount(0);
  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
});

test("a chip asks in this chat, and none of them trades", async ({ page }) => {
  const asked = await ask(page, true);
  const chips = page.getByTestId("card-follow-ups").getByRole("button");
  await expect(chips.filter({ hasText: /paper|trade|buy|sell/i })).toHaveCount(0);
  await chips.filter({ hasText: "What would change this read?" }).click();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1]).toBe("What would change the read on the Philadelphia Eagles game?");
  // The same question is not offered again, and only the latest reply offers any.
  await expect(page.getByText(CLOSING)).toHaveCount(2);
  await expect(chips.filter({ hasText: "What would change this read?" })).toHaveCount(0);
});

test("the cards are still there after a reload", async ({ page }) => {
  await ask(page, true);
  await page.reload();
  await expect(factCard(page, "NFL schedule")).toContainText("Mesa Foxes");
  await expect(page.getByTestId("fact-card")).toHaveCount(CARD_COUNT);
});

test("without the flag the reply has no cards", async ({ page }) => {
  await ask(page, false);
  await expect(page.getByTestId("viz-matchup_probability")).toHaveCount(1);
  await expect(page.getByTestId("fact-card")).toHaveCount(0);
  await expect(page.getByTestId("agent-result-card")).toHaveCount(0);
  await expect(page.getByTestId("fact-unreadable")).toHaveCount(0);
});
