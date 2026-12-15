import { expect, test } from "@playwright/test";
import { launchApp, mockApi, openAgentChat, openAsk, signIn } from "./harness.ts";

/**
 * Owner, 2026-12-13: a visitor who uses the free questions and then signs
 * in comes back to the same conversation, and the question that hit the
 * sign-in wall is answered. A question asking for an opinion on a bet is
 * answered in the chat, never opened as a market page. The stream is scripted.
 */
const sse = (text: string) =>
  `data: ${JSON.stringify({ type: "text", delta: text })}\n\ndata: ${JSON.stringify({ type: "done" })}\n\n`;

test("the thread survives the sign-in wall, a reload and the sign-in", async ({ page }) => {
  await mockApi(page);
  let free = 1;
  let signedIn = false;
  await page.route("**/api/analyze/chat", (route) => {
    if (signedIn) {
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse("The Dolphins lead the series."),
      });
    }
    if (free > 0) {
      free -= 1;
      return route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: sse("Three games stand out today."),
      });
    }
    return route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "Log in to keep asking." }),
    });
  });
  await launchApp(page);
  const dock = await openAsk(page);
  await dock.fill("what should I watch today");
  await dock.press("Enter");
  await expect(page.getByText("Three games stand out today.")).toBeVisible();

  // The next question is refused: the free questions are used up.
  await dock.fill("how have the Bears done against the Dolphins");
  await dock.press("Enter");
  await expect(page.getByText("how have the Bears done against the Dolphins")).toBeVisible();
  // Wait for the refusal itself: reloading before it arrives would store an
  // interrupted answer, not a question waiting on sign-in.
  await expect(page.getByText("Log in to keep asking.").first()).toBeVisible();

  // A sign-in can reload the page: the conversation is still there.
  await page.reload();
  await expect(page.getByText("Three games stand out today.")).toBeVisible();
  await expect(page.getByText("how have the Bears done against the Dolphins")).toBeVisible();

  // Signed in: the refused question is asked again and answered in place.
  signedIn = true;
  await signIn(page);
  await expect(page.getByText("The Dolphins lead the series.")).toBeVisible();
  await expect(page.getByText("Three games stand out today.")).toBeVisible();
  await expect(page.getByText("how have the Bears done against the Dolphins")).toHaveCount(1);
});

test("signed in, 'which team should I bet on' is answered in the chat", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/analyze/chat", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sse("The evidence leans to the Bears."),
    }),
  );
  await launchApp(page);
  await signIn(page);
  const dock = await openAsk(page);
  await dock.fill(
    "based on your analysis, which team do you think I should bet on for this game -- Bears vs Dolphins",
  );
  await dock.press("Enter");
  await expect(page.getByText("The evidence leans to the Bears.")).toBeVisible();
});

test("the agent page offers exactly six starter prompts", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  await signIn(page);
  await openAgentChat(page);
  const starters = page.getByTestId("agent-starter-prompt");
  await expect(starters).toHaveCount(6);
  await expect(starters).toHaveText([
    "Create / Manage Agent",
    "Daily Brief",
    "Today's NFL markets",
    "Recommend a bet",
    "Build a thesis",
    "Hedge my exposure",
  ]);
  // The research conversation is kept behind this one, not shown with it.
  await expect(
    page.getByText(/Start Trading With Your First/).filter({ visible: true }),
  ).toHaveCount(0);

  // "Build a thesis" needs a game: it lands in the dock to complete, unsent.
  await starters.filter({ hasText: "Build a thesis" }).click();
  await expect(
    page.getByTestId("ask-mantua-panel").getByRole("textbox", { name: /ask mantua/i }),
  ).toHaveValue(/Take a deeper look at \[GAME\]\./);
  await expect(starters).toHaveCount(6);
});
