import { expect, test } from "@playwright/test";
import { launchApp, openAgentChat, sendAgentPrompt, signIn } from "../harness.ts";
import { AGENT_FACT_CARDS, agentFrames, scriptAgent } from "../fixtures-agent-cards.ts";
import { pageOverflow } from "../fixtures-fact-cards.ts";
import { mockMobileApi } from "./fixtures-mobile.ts";
import { TOUCH_TARGET_PX } from "../../src/lib/mobile.ts";

/** The Sports Agent's full results fit a phone, and Confirm is a touch target. */
test("the protected result cards fit a phone", async ({ page }) => {
  await mockMobileApi(page, { termsAccepted: true });
  await scriptAgent(page, agentFrames(true));
  await launchApp(page);
  await signIn(page);
  await openAgentChat(page);
  await sendAgentPrompt(page);

  await expect(page.getByTestId("fact-card")).toHaveCount(AGENT_FACT_CARDS);
  const box = await page.getByRole("button", { name: "Confirm combo" }).boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
  expect(await pageOverflow(page)).toBe(0);
  // Each card stays inside the chat: only a table scrolls, in its own box.
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="fact-card"], [data-testid="card-detail"]')]
      .filter((c) => c.scrollWidth > c.clientWidth + 1)
      .map((c) => c.getAttribute("aria-label") ?? "detail"),
  );
  expect(wide).toEqual([]);
  await page.screenshot({
    path: `test-results/agent-protected-${test.info().project.name}.png`,
    fullPage: true,
  });
});
