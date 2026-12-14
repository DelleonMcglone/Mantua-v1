import { expect, test } from "@playwright/test";
import { launchApp, mockApi, signIn } from "./harness.ts";

/**
 * The notification bell (owner, 2026-12-13): an unread count in the header,
 * a panel of recorded activity under three tabs, a toast for what arrives
 * while the app is open, and read state that sticks. The API is scripted.
 */
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  topic: "trades",
  mode: "live",
  tone: "success",
  title: "Trade executed",
  body: "You bought Eagles YES for $100.00.",
  url: "/?open=profile",
  createdAt: at(1),
  read: false,
  ...over,
});

test("the bell counts, lists, filters, toasts and marks read", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  const items = [
    row("n3", {
      topic: "positions",
      tone: "warning",
      title: "Eagles down 8¢ since you bought",
      body: "Now 54¢, entry 62¢. Cut the loss or hold.",
      createdAt: at(12),
    }),
    row("n2", {
      topic: "agent",
      tone: "info",
      title: "Your agent hedged",
      body: "Reduced Eagles exposure from $100 to $75.",
      url: "/?open=agent",
      createdAt: at(4),
    }),
    row("n1", {
      topic: "settlement",
      tone: "info",
      title: "Market settled",
      read: true,
      createdAt: at(60),
    }),
  ];
  const read: unknown[] = [];
  await page.route("**/api/notifications?**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items, unread: items.filter((i) => !i.read).length }),
    }),
  );
  await page.route("**/api/notifications/read", (route) => {
    const body = route.request().postDataJSON() as { ids?: string[]; all?: boolean };
    read.push(body);
    for (const i of items) if (body.all || body.ids?.includes(i.id)) i.read = true;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, unread: items.filter((i) => !i.read).length }),
    });
  });
  await launchApp(page);
  // Signed out: no bell.
  await expect(page.getByTestId("notification-bell")).toHaveCount(0);
  await signIn(page);

  const bell = page.getByTestId("notification-bell");
  await expect(page.getByTestId("notification-badge")).toHaveText("2");
  // Nothing already there on first load is replayed as a toast.
  await expect(page.getByTestId("notification-toast")).toHaveCount(0);

  // A trade confirmation arrives while the app is open: one toast, badge 3.
  items.unshift(row("n4"));
  await page.evaluate(() => window.dispatchEvent(new Event("mantua:notifications-refresh")));
  const toast = page.getByTestId("notification-toast");
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText("Trade executed");
  await expect(page.getByTestId("notification-badge")).toHaveText("3");

  await bell.click();
  const panel = page.getByTestId("notification-panel");
  await expect(panel).toContainText("3 unread");
  // The open panel is not covered by the toast.
  await expect(toast).toHaveCount(0);
  const rows = panel.getByTestId("notification-row");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toContainText("Risk management · 12 minutes ago");
  await page.screenshot({ path: "test-results/notifications.png" });

  await panel.getByRole("tab", { name: "Agents" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Agent activity · 4 minutes ago");
  await panel.getByRole("tab", { name: "Trades" }).click();
  await expect(rows).toHaveCount(2);

  // Opening a row marks it read and goes to the page it names.
  await panel.getByRole("tab", { name: "Agents" }).click();
  await rows.first().click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId("notification-badge")).toHaveText("2");
  expect(read).toEqual([{ ids: ["n2"] }]);

  await bell.click();
  await panel.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByTestId("notification-badge")).toHaveCount(0);
  await expect(panel).toContainText("You're all caught up");
});

test("an agent action opens its record, and the inbox switches save", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  const items = [
    row("a1", {
      topic: "agent",
      mode: "paper",
      tone: "info",
      title: "Agent reduced your position",
      body: "Exposure on Eagles went from $100.00 to $75.00.",
      detail: {
        status: "executed",
        action: "Reduce position exposure",
        previousExposureUsd: 100,
        currentExposureUsd: 75,
        reason: "The line moved after the injury report.",
        trigger: "Scheduled agent run",
        authorization: "Your paper trading policy",
        executionMode: "Paper trading",
        marketSource: "Polymarket",
        reference: null,
      },
    }),
    row("t1", { mode: "paper", title: "Paper trade filled", detail: null }),
  ];
  await page.route("**/api/notifications?**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items, unread: 2 }),
    }),
  );
  await page.route("**/api/notifications/read", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, unread: 1 }),
    }),
  );
  const topics = {
    trades: true,
    agent: true,
    positions: true,
    games: true,
    settlement: true,
    summary: true,
    approval: true,
    market: true,
  };
  const saved: unknown[] = [];
  const email = { on: false, address: "d••••••@mantua.ai" };
  await page.route("**/api/notifications/preferences", (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as { topics?: typeof topics; email?: boolean };
      if (body.topics) {
        saved.push(body.topics);
        Object.assign(topics, body.topics);
      }
      if (body.email !== undefined) email.on = body.email;
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, topics, email }),
    });
  });
  await launchApp(page);
  await signIn(page);

  await page.getByTestId("notification-bell").click();
  const panel = page.getByTestId("notification-panel");
  await expect(panel.getByTestId("notification-row").first()).toContainText(
    "Agent activity · Paper",
  );
  await expect(panel.getByTestId("notification-row").nth(1)).toContainText("Paper trade ·");
  // Only the agent's action carries a record.
  const reasoning = panel.getByTestId("notification-reasoning");
  await expect(reasoning).toHaveCount(1);
  await reasoning.click();

  const detail = page.getByTestId("agent-detail");
  await expect(detail).toContainText("Executed");
  await expect(detail).toContainText("Reduce position exposure");
  await expect(detail.getByTestId("agent-detail-prev")).toHaveText("$100.00");
  await expect(detail.getByTestId("agent-detail-now")).toHaveText("$75.00");
  await expect(detail).toContainText("25% reduction in exposure");
  await expect(detail.getByTestId("agent-detail-reason")).toHaveText(
    "The line moved after the injury report.",
  );
  for (const text of [
    "Scheduled agent run",
    "Your paper trading policy",
    "Paper trading",
    "Polymarket",
  ]) {
    await expect(detail).toContainText(text);
  }
  await page.screenshot({ path: "test-results/agent-detail.png" });
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);

  // The switches live with the other notification settings on the profile.
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("mantua:open-launch-url", { detail: "/?open=profile" })),
  );
  const prefs = page.getByTestId("inbox-prefs");
  await expect(prefs).toBeVisible();
  const games = prefs.getByTestId("inbox-pref-games");
  await expect(games).toBeChecked();
  await games.uncheck();
  await expect(games).not.toBeChecked();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toEqual({ ...topics, games: false });
  for (const label of [
    "Daily portfolio summary",
    "Agent authorization requests",
    "Market probability changes",
  ]) {
    await expect(prefs).toContainText(label);
  }

  // Email is off until asked for, and says where it would go.
  const emailBox = prefs.getByTestId("inbox-pref-email");
  await expect(emailBox).not.toBeChecked();
  await expect(prefs).toContainText("Sent to d••••••@mantua.ai");
  await emailBox.check();
  await expect.poll(() => email.on).toBe(true);
  await expect(emailBox).toBeChecked();
});
