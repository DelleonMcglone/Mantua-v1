import { expect, test, type Page } from "@playwright/test";
import { launchApp, mockApi, minimizeAsk, openAsk, signIn } from "./harness.ts";

/**
 * Owner, 2026-12-14 (homepage and agent UX): testers missed the input bar
 * at the bottom of the page. Chat now opens from a labeled floating Ask
 * Mantua button; the home page's two tall cards are a compact Mantua
 * Intelligence section; and the Sports Agent card says what the account's
 * own data says. The analyst stream is scripted.
 */
const sse = (text: string) =>
  `data: ${JSON.stringify({ type: "text", delta: text })}\n\ndata: ${JSON.stringify({ type: "done" })}\n\n`;

async function scriptAnalyst(page: Page): Promise<{ asked: string[] }> {
  const seen = { asked: [] as string[] };
  await page.route("**/api/analyze/chat", (route) => {
    const body = route.request().postDataJSON() as { message: string };
    seen.asked.push(body.message);
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sse("Three games stand out today."),
    });
  });
  return seen;
}

const agentWallet = (page: Page, status: number, body: unknown) =>
  page.route("**/api/agent/portfolio**", (route) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }),
  );

test("no input bar sits at the bottom of the page; a labeled button opens the assistant", async ({
  page,
}) => {
  await mockApi(page);
  await launchApp(page);
  await expect(page.getByTestId("command-input")).toHaveCount(0);
  const launcher = page.getByTestId("ask-mantua-launcher");
  await expect(launcher).toBeVisible();
  await expect(launcher).toHaveText("Ask Mantua");
  // Not opened on its own.
  await expect(page.getByTestId("ask-mantua-panel")).toHaveCount(0);

  // Keyboard: Enter on the button opens the panel with the cursor in the
  // input; Escape minimizes it and hands focus back.
  await launcher.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("dialog", { name: "Ask Mantua" });
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("command-input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(launcher).toBeFocused();
});

test("minimizing and moving between pages keeps the conversation and the draft", async ({
  page,
}) => {
  await mockApi(page);
  const analyst = await scriptAnalyst(page);
  await launchApp(page);
  const input = await openAsk(page);
  await input.fill("what should I watch today");
  await input.press("Enter");
  const panel = page.getByTestId("ask-mantua-panel");
  await expect(panel.getByText("Three games stand out today.")).toBeVisible();
  await input.fill("half a thought");

  await minimizeAsk(page);
  await expect(panel).toBeHidden();
  // Another page: the header's league bar.
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "NFL" })).toBeVisible();

  await page.getByTestId("ask-mantua-launcher").click();
  await expect(panel.getByText("Three games stand out today.")).toBeVisible();
  await expect(input).toHaveValue("half a thought");
  expect(analyst.asked).toEqual(["what should I watch today"]);

  // A reload restores the open panel and the thread.
  await page.reload();
  await expect(panel.getByText("Three games stand out today.")).toBeVisible();
});

test("Start Research opens the same assistant and asks the day's prompt once", async ({ page }) => {
  await mockApi(page);
  const analyst = await scriptAnalyst(page);
  await launchApp(page);
  const section = page.getByTestId("mantua-intelligence");
  await expect(section.getByRole("heading", { name: "Mantua Intelligence" })).toBeVisible();
  // No league is named as tradable: a game trades once its market opens.
  await expect(page.getByTestId("research-coverage")).toHaveText(
    "Leagues show schedules, facts and odds. A game can be traded once its market opens. Until then its card reads Market pending.",
  );
  await section.getByRole("button", { name: "Start Research" }).click();
  const panel = page.getByTestId("ask-mantua-panel");
  await expect(panel.getByText("Three games stand out today.")).toBeVisible();
  await expect(panel.getByText("Analyze today's games, matchups and markets")).toHaveCount(1);
  expect(analyst.asked).toEqual(["Analyze today's games, matchups and markets"]);
  // No second chat surface: the page behind is still the home page.
  await expect(page.getByTestId("panel-page")).toHaveCount(0);
  await expect(section).toBeVisible();
});

test("signed out, the agent card offers Create Agent and asks for login", async ({ page }) => {
  await mockApi(page);
  await launchApp(page);
  const card = page.getByTestId("agent-card");
  await expect(card).toContainText("Create Your Sports Agent");
  await card.getByRole("button", { name: "Create Agent" }).click();
  // The age step comes before the login (D-201).
  await page.getByRole("button", { name: "I already have an account" }).click();
  await expect(page.getByText("Log in or sign up")).toBeVisible();
  // Signed out there is no Sports Agent conversation to switch to.
  await page.keyboard.press("Escape");
  await openAsk(page);
  await expect(page.getByTestId("ask-view-agent")).toHaveCount(0);
});

test("signed in with no agent, Create Agent opens the agent's own conversation", async ({
  page,
}) => {
  await mockApi(page, { termsAccepted: true });
  await agentWallet(page, 404, { error: "No agent wallet", code: "AGENT_WALLET_NOT_FOUND" });
  await launchApp(page);
  await signIn(page);
  const card = page.getByTestId("agent-card");
  await expect(card).toHaveAttribute("data-state", "create");
  await expect(card.getByTestId("agent-card-facts")).toHaveCount(0);
  await card.getByRole("button", { name: "Create Agent" }).click();
  const panel = page.getByTestId("ask-mantua-panel");
  await expect(panel.getByText("Your Sports Agent")).toBeVisible();
  await expect(page.getByTestId("ask-view-agent")).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByTestId("agent-starter-prompt")).toHaveCount(6);

  // Signing out drops the account's conversation.
  await page.evaluate(() => {
    window.__mantuaE2E?.logout();
  });
  await expect(page.getByTestId("ask-view-agent")).toHaveCount(0);
  await expect(panel.getByTestId("agent-starter-prompt")).toHaveCount(0);
});

test("with an agent, the card shows its real status and balance and Manage Agent opens the Agent tab", async ({
  page,
}) => {
  await mockApi(page, { termsAccepted: true });
  await agentWallet(page, 200, {
    address: "0x0eea000000000000000000000000000000009c03",
    balances: [
      {
        symbol: "USDC",
        address: "0x3600000000000000000000000000000000000000",
        decimals: 6,
        balanceRaw: "42500000",
        usdValue: 42.5,
      },
    ],
    positions: [],
    transactions: [],
  });
  await page.route("**/api/agent/policy", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "paused",
        autoTradeEnabled: false,
        maxStakePerTradeUsd: 25,
        riskLevel: "conservative",
        allowedLeagues: [],
        hedge: {
          maxSizeUsd: 10,
          maxExposureUsd: 50,
          minConfidenceBps: 6000,
          cooldownMinutes: 0,
          dailyBudgetUsd: 25,
          allowedMarketTypes: ["moneyline"],
        },
        persisted: true,
      }),
    }),
  );
  await launchApp(page);
  await signIn(page);
  const card = page.getByTestId("agent-card");
  await expect(card).toContainText("Your Sports Agent");
  await expect(card.getByTestId("agent-card-facts")).toContainText("Paused");
  await expect(card.getByTestId("agent-card-facts")).toContainText("$42.50");
  await card.getByRole("button", { name: "Manage Agent" }).click();
  await expect(page.getByTestId("portfolio-tab-agent")).toHaveAttribute("data-state", "active");
  // The existing page, not a new one, and no panel was opened for it.
  await expect(page.getByTestId("ask-mantua-panel")).toHaveCount(0);
});

test("when the agent read fails the card offers a retry, never 'Create Agent'", async ({
  page,
}) => {
  await mockApi(page, { termsAccepted: true });
  let fail = true;
  await page.route("**/api/agent/portfolio**", (route) =>
    fail
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Upstream unavailable" }),
        })
      : route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            address: "0x0eea000000000000000000000000000000009c03",
            balances: [],
            positions: [],
            transactions: [],
          }),
        }),
  );
  await launchApp(page);
  await signIn(page);
  const card = page.getByTestId("agent-card");
  await expect(card).toHaveAttribute("data-state", "retry");
  await expect(card).toContainText("Your Sports Agent");
  await expect(card.getByRole("button", { name: "Create Agent" })).toHaveCount(0);
  fail = false;
  await card.getByRole("button", { name: "Retry" }).click();
  await expect(card).toHaveAttribute("data-state", "manage");
});

test("a command that names a page goes there and gets the panel out of the way", async ({
  page,
}) => {
  await mockApi(page);
  await launchApp(page);
  const input = await openAsk(page);
  await input.fill("Show me the NFL markets this week");
  await input.press("Enter");
  await expect(page.getByRole("heading", { name: "Markets" })).toBeVisible();
  await expect(page.getByTestId("ask-mantua-panel")).toBeHidden();
  await expect(page.getByTestId("ask-mantua-launcher")).toBeVisible();
});

// P1 — the one-time introduction and what the page offers the assistant.
test("a first visit is shown where Ask Mantua lives, once", async ({ page }) => {
  await mockApi(page, { askIntro: true });
  await launchApp(page);
  const intro = page.getByTestId("ask-mantua-intro");
  await expect(intro).toContainText("Ask Mantua lives here");
  await expect(page.getByTestId("ask-mantua-launcher")).toHaveAttribute(
    "aria-describedby",
    "ask-mantua-intro",
  );
  // It never opens the assistant itself.
  await expect(page.getByTestId("ask-mantua-panel")).toBeHidden();
  await intro.getByRole("button", { name: "Dismiss" }).click();
  await expect(intro).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("ask-mantua-launcher")).toBeVisible();
  await expect(intro).toHaveCount(0);
});

test("opening the assistant is the introduction's other way out", async ({ page }) => {
  await mockApi(page, { askIntro: true });
  await launchApp(page);
  await expect(page.getByTestId("ask-mantua-intro")).toBeVisible();
  await openAsk(page);
  await minimizeAsk(page);
  await expect(page.getByTestId("ask-mantua-launcher")).toBeVisible();
  await expect(page.getByTestId("ask-mantua-intro")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("ask-mantua-launcher")).toBeVisible();
  await expect(page.getByTestId("ask-mantua-intro")).toHaveCount(0);
});

test("on a market page the assistant offers the game in view, and asks it once", async ({
  page,
}) => {
  await mockApi(page);
  const seen = await scriptAnalyst(page);
  await launchApp(page);
  await openAsk(page);
  // The home page offers its Featured Matchup, not a market game.
  await expect(page.getByTestId("ask-context")).not.toContainText("Kansas City Chiefs");
  await minimizeAsk(page);

  await page.goto("/?open=market&league=nfl");
  await openAsk(page);
  const offer = page.getByTestId("ask-context");
  await expect(offer).toContainText("Kansas City Chiefs at Las Vegas Raiders");
  // Nothing is asked until the button is pressed.
  expect(seen.asked).toEqual([]);
  await offer.getByRole("button", { name: "Analyze this game" }).click();
  await expect(page.getByTestId("ask-mantua-panel")).toContainText("Three games stand out today.");
  expect(seen.asked).toEqual(["Analyze Kansas City Chiefs at Las Vegas Raiders"]);
});

test("on the profile the assistant offers a review of the signed-in user's positions", async ({
  page,
}) => {
  await mockApi(page, { termsAccepted: true });
  await agentWallet(page, 200, {
    address: "0x0eea000000000000000000000000000000009c03",
    balances: [],
    positions: [],
    transactions: [],
  });
  const asked: string[] = [];
  await page.route("**/api/agent/chat", (route) => {
    asked.push((route.request().postDataJSON() as { message: string }).message);
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: sse("You hold no positions."),
    });
  });
  await launchApp(page);
  await signIn(page);
  await page.getByTestId("agent-card").getByRole("button", { name: "Manage Agent" }).click();
  await expect(page.getByTestId("portfolio-tab-agent")).toBeVisible();
  await openAsk(page);
  const offer = page.getByTestId("ask-context");
  await expect(offer).toContainText("Your portfolio");
  await offer.getByRole("button", { name: "Review my positions" }).click();
  await expect(page.getByTestId("ask-view-agent")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => asked).toEqual(["Review my positions and P&L"]);

  // Signed out, the account's portfolio is not offered.
  await page.evaluate(() => {
    window.__mantuaE2E?.logout();
  });
  await expect(page.getByTestId("ask-context")).toHaveCount(0);
});

// P2 — anonymous usage counts: names from a fixed list, never the words.
test("usage events name what happened and carry no text, wallet or account", async ({ page }) => {
  await mockApi(page, { termsAccepted: true });
  await scriptAnalyst(page);
  await agentWallet(page, 200, {
    address: "0x0eea000000000000000000000000000000009c03",
    balances: [],
    positions: [],
    transactions: [],
  });
  const events: Record<string, unknown>[] = [];
  const headers: Record<string, string>[] = [];
  await page.route("**/api/usage", (route) => {
    events.push(route.request().postDataJSON() as Record<string, unknown>);
    headers.push(route.request().headers());
    return route.fulfill({ status: 204, body: "" });
  });
  const names = () => events.map((e) => e.name);
  await launchApp(page);

  await page.getByTestId("ask-mantua-launcher").click();
  await expect.poll(names).toEqual(["ask_first_open", "ask_open_launcher"]);
  expect(typeof events[0]?.elapsedMs).toBe("number");
  const input = page.getByTestId("ask-mantua-panel").getByRole("textbox");
  await input.fill("analyze the Eagles and Cowboys");
  await input.press("Enter");
  await expect.poll(names).toContain("ask_message_research");
  await minimizeAsk(page);
  await page.getByTestId("ask-mantua-launcher").click();
  await expect.poll(() => names().slice(-2)).toEqual(["ask_open_launcher", "ask_return"]);
  await minimizeAsk(page);

  await page.getByTestId("research-card").getByRole("button", { name: "Start Research" }).click();
  await expect
    .poll(() => names().slice(-3))
    .toEqual(["ask_open_research_cta", "ask_return", "ask_message_research"]);
  await minimizeAsk(page);

  await signIn(page);
  await page.getByTestId("agent-card").getByRole("button", { name: "Manage Agent" }).click();
  await expect.poll(() => names().at(-1)).toBe("agent_manage");

  // Every event is a name, phone or desktop, and at most a time.
  for (const event of events) {
    expect(Object.keys(event).filter((k) => !["name", "surface", "elapsedMs"].includes(k))).toEqual(
      [],
    );
    expect(event.surface).toBe("desktop");
  }
  expect(JSON.stringify(events)).not.toContain("Eagles");
  // Sent without the sign-in token.
  expect(headers.every((h) => !("authorization" in h) && !("cookie" in h))).toBe(true);
});

test("the home page offers the Featured Matchup as facts when its league has no market", async ({
  page,
}) => {
  await mockApi(page);
  const seen = await scriptAnalyst(page);
  await launchApp(page);
  await expect(page.getByTestId("featured-matchup")).toBeVisible();
  await openAsk(page);
  const offer = page.getByTestId("ask-context");
  await expect(offer).toContainText("Miami Heat at Denver Nuggets");
  // An NBA game has no market here: it is never offered as an analysis.
  await expect(offer.getByRole("button", { name: "Analyze this game" })).toHaveCount(0);
  await offer.getByRole("button", { name: "About this game" }).click();
  await expect(page.getByTestId("ask-mantua-panel")).toContainText("Three games stand out today.");
  expect(seen.asked).toEqual(["Tell me about the Denver Nuggets game (NBA)"]);
});

test("after a question about another game the page offer leaves, and a new page brings one back", async ({
  page,
}) => {
  await mockApi(page);
  const seen = await scriptAnalyst(page);
  await launchApp(page);
  await expect(page.getByTestId("featured-matchup")).toBeVisible();
  const input = await openAsk(page);
  await expect(page.getByTestId("ask-context")).toContainText("Miami Heat at Denver Nuggets");
  // An NFL question asked over the home page: the NBA offer is not left under the answer.
  await input.fill("Research tomorrow's NFL matchup. Who has the edge, and is there a trade?");
  await input.press("Enter");
  await expect(page.getByTestId("ask-mantua-panel")).toContainText("Three games stand out today.");
  expect(seen.asked).toHaveLength(1);
  await expect(page.getByTestId("ask-context")).toHaveCount(0);

  // A market page with a game in view offers that game again.
  await minimizeAsk(page);
  await page.goto("/?open=market&league=nfl");
  await openAsk(page);
  await expect(page.getByTestId("ask-context")).toContainText(
    "Kansas City Chiefs at Las Vegas Raiders",
  );
});

test("a schedule-only league page offers its day's games, and the offer leaves with the page", async ({
  page,
}) => {
  await mockApi(page);
  const seen = await scriptAnalyst(page);
  await launchApp(page);
  await page
    .getByRole("navigation", { name: "Leagues" })
    .getByRole("button", { name: "NBA", exact: true })
    .click();
  await openAsk(page);
  const offer = page.getByTestId("ask-context");
  await expect(offer).toContainText("NBA schedule");
  // The home page's featured game is no longer on offer here.
  await expect(offer).not.toContainText("Miami Heat");
  await offer.getByRole("button", { name: "What's on today?" }).click();
  await expect.poll(() => seen.asked).toEqual(["What NBA games are on today?"]);
});
