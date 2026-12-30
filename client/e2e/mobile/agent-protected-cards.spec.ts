import { expect, test } from "@playwright/test";
import { launchApp, openAgentChat, sendAgentPrompt, signIn } from "../harness.ts";
import {
  BASKET,
  BASKET_FILLS,
  EXIT_PREVIEW,
} from "../../src/features/analyze/facts/agent-fixtures.ts";
import { read } from "../fixtures-visualizations.ts";
import { AGENT_FACT_CARDS, agentFrames, flag, scriptAgent } from "../fixtures-agent-cards.ts";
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

test("the previews and what became of an order fit a phone", async ({ page }) => {
  const settle = {
    tool: "settle_job",
    args: { jobId: "12", reason: `0x${"ab".repeat(32)}` },
    previewId: "77777777-7777-4777-8777-777777777777",
  };
  await mockMobileApi(page, { termsAccepted: true });
  await scriptAgent(page, [
    ...read("p1", "mantua_simulate_basket", BASKET).map(flag),
    ...read("p2", "mantua_preview_action", EXIT_PREVIEW).map(flag),
    ...read("p3", "mantua_preview_action", settle).map(flag),
    ...read("p4", "mantua_execute_basket", BASKET_FILLS).map(flag),
    { type: "done" },
  ]);
  await launchApp(page);
  await signIn(page);
  await openAgentChat(page);
  await sendAgentPrompt(page);

  await expect(page.getByText(settle.args.reason)).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Confirm|Approve)$/ })).toHaveCount(3);
  expect(await pageOverflow(page)).toBe(0);
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="basket-"], [data-testid="card-detail"]')]
      .filter((c) => c.scrollWidth > c.clientWidth + 1)
      .map((c) => c.textContent),
  );
  expect(wide).toEqual([]);
  await page.screenshot({
    path: `test-results/agent-previews-${test.info().project.name}.png`,
    fullPage: true,
  });
});
