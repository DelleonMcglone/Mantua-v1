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
