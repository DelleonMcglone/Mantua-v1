import { expect, test } from "@playwright/test";
import { CSV_BODY, mockAggregator } from "./fixtures-aggregator.ts";
import { launchApp, mockApi } from "./harness.ts";

/**
 * Beta iteration 1 — the market aggregator in a real browser: one search
 * returns the same team's market on Mantua, Polymarket and Kalshi, each
 * with its price and fees, side by side; the price history of each is
 * charted together and downloads as a CSV; and the page is reachable from
 * the league page and from a market page.
 */
test("one search compares Mantua, Polymarket and Kalshi side by side with fees", async ({
  page,
}) => {
  await mockApi(page);
  const { searches } = await mockAggregator(page);
  await launchApp(page);
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();
  await page.getByTestId("league-compare").click();
  await expect(page.getByRole("heading", { name: "Compare platforms" })).toBeVisible();

  await page.getByTestId("compare-search").fill("Bears Jaguars");
  await page.getByTestId("compare-submit").click();

  const result = page.getByTestId("compare-result");
  await expect(result).toHaveCount(1);
  await expect(
    result.getByRole("heading", { name: "Jacksonville Jaguars @ Chicago Bears" }),
  ).toBeVisible();
  await expect(result.getByTestId("compare-team")).toHaveText("Chicago Bears");

  // Every supported platform has a row, in one table, with price and fee.
  const table = result.getByTestId("comparison-table");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  const mantua = table.getByTestId("platform-mantua");
  const poly = table.getByTestId("platform-polymarket");
  const kalshi = table.getByTestId("platform-kalshi");
  await expect(mantua.getByTestId("price")).toHaveText("61¢");
  await expect(poly.getByTestId("price")).toHaveText("60.5¢");
  await expect(kalshi.getByTestId("price")).toHaveText("61.5¢");
  await expect(mantua.getByTestId("fee")).toContainText("Pool fee");
  await expect(poly.getByTestId("fee")).toContainText("5%");
  await expect(kalshi.getByTestId("fee")).toContainText("7%");
  // Kalshi's rates were not read first-hand: the fee says so and names the
  // document they came from, not just a host.
  await expect(kalshi.getByTestId("fee")).toContainText("Not confirmed");
  await expect(kalshi.getByTestId("fee-caveat")).toContainText("Unconfirmed rates");
  await expect(kalshi.getByTestId("fee-source")).toContainText(
    "Rates from (not read first-hand): kalshi.com/docs/kalshi-fee-schedule.pdf",
  );
  await expect(poly.getByTestId("fee-source")).toHaveText("Source: docs.polymarket.com");
  await expect(poly.getByTestId("fee-caveat")).toHaveCount(0);
  // The time under each name is when the price was read or captured.
  await expect(kalshi).toContainText("price read just now");
  await expect(mantua).toContainText("price captured just now");
  // Kalshi's link opens its list of games, and is named for that.
  await expect(kalshi.getByRole("link", { name: /Kalshi's NFL games/ })).toHaveAttribute(
    "href",
    "https://kalshi.com/markets/kxnflgame",
  );

  // The effective cost of the chosen stake, the book, liquidity and volume.
  await expect(table.getByRole("columnheader", { name: "Cost for $100" })).toBeVisible();
  await expect(mantua.getByTestId("cost")).toContainText("$100.00 incl. $0.10 fee");
  await expect(poly.getByTestId("cost")).toContainText("$101.95 incl. $1.95 fee");
  await expect(kalshi.getByTestId("cost")).toContainText("$102.48 incl. $2.66 fee");
  await expect(kalshi.getByTestId("cost")).toContainText("161 contracts at 63.6¢ each");
  await expect(mantua.getByTestId("book")).toHaveText("pool, no book");
  await expect(poly.getByTestId("book")).toHaveText("60¢ / 61¢ (1¢ wide)");
  await expect(poly.getByTestId("liquidity")).toHaveText("$45,000");
  await expect(kalshi.getByTestId("liquidity")).toHaveText("unavailable");
  await expect(kalshi.getByTestId("volume")).toHaveText("80,000 contracts (all time)");
  await expect(poly.getByRole("link", { name: /Open on Polymarket/ })).toHaveAttribute(
    "href",
    "https://polymarket.com/event/nfl-jax-chi-2026-12-13",
  );

  // History: the platforms overlaid on one chart, the missing one named.
  const chart = result.getByTestId("history-chart");
  await expect(chart.locator("[data-series='mantua']")).toBeVisible();
  await expect(chart.locator("[data-series='polymarket']")).toBeVisible();
  await expect(chart.locator("[data-series='kalshi']")).toHaveCount(0);
  await expect(chart.getByTestId("history-legend")).toContainText("Mantua");
  await expect(chart.getByTestId("history-legend")).toContainText("Polymarket");
  await expect(chart.getByTestId("history-missing")).toContainText(
    "Kalshi did not return its price history",
  );

  // …and exportable.
  const csv = chart.getByTestId("download-csv");
  await expect(csv).toHaveAttribute(
    "href",
    "/api/markets/aggregate/history?providerEventId=401772900&side=home&format=csv",
  );
  // The link is a plain download; read what it serves through the page.
  const served = await page.evaluate(
    async (href) => {
      const res = await fetch(href);
      return { type: res.headers.get("content-type"), body: await res.text() };
    },
    (await csv.getAttribute("href")) ?? "",
  );
  expect(served.type).toContain("text/csv");
  expect(served.body).toBe(CSV_BODY);

  // A new stake re-costs every platform; flipping prices the other team.
  await page.getByTestId("compare-stake").fill("200");
  await page.getByTestId("compare-submit").click();
  await expect(table.getByRole("columnheader", { name: "Cost for $200" })).toBeVisible();
  await expect(kalshi.getByTestId("cost")).toContainText("$204.96 incl. $5.32 fee");
  expect(searches.at(-1)?.get("stake")).toBe("200");

  await page.getByTestId("compare-flip").click();
  await expect(page.getByTestId("compare-team")).toHaveText("Jacksonville Jaguars");
  await expect(page.getByTestId("platform-mantua").getByTestId("price")).toHaveText("39¢");
  await expect(page.getByTestId("platform-kalshi").getByTestId("price")).toHaveText("38.5¢");

  await expect(page.getByTestId("compare-page")).not.toContainText(/x402|marketplace/i);
});

test("a platform with no market or no read still has its row, and no match says so", async ({
  page,
}) => {
  await mockApi(page);
  await mockAggregator(page);
  await launchApp(page);
  await page.goto("/?open=compare&q=bears%20thin");

  const table = page.getByTestId("comparison-table");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.getByTestId("platform-mantua")).toHaveAttribute("data-status", "ok");
  await expect(table.getByTestId("platform-polymarket")).toContainText("No market found");
  await expect(table.getByTestId("platform-kalshi")).toContainText("Unavailable");
  await expect(table.getByTestId("platform-kalshi")).toContainText("not estimated");

  await page.getByTestId("compare-search").fill("zzzz");
  await page.getByTestId("compare-submit").click();
  await expect(page.getByTestId("compare-no-match")).toContainText("No upcoming or live NFL game");
  await expect(page.getByTestId("compare-result")).toHaveCount(0);
});

test("a market page opens the comparison for its own game, and Mantua's row leads back", async ({
  page,
}) => {
  await mockApi(page);
  const { searches } = await mockAggregator(page);
  await launchApp(page);
  await page.getByRole("button", { name: "NFL", exact: true }).first().click();
  await page.getByTestId("game-row").first().click();
  await page.getByTestId("market-compare").click();

  await expect(page.getByRole("heading", { name: "Compare platforms" })).toBeVisible();
  await expect(page.getByTestId("compare-search")).toHaveValue(
    /Kansas City Chiefs|Las Vegas Raiders/,
  );
  expect(searches.at(-1)?.get("q")).toMatch(/Chiefs/);

  // Mantua's row opens Mantua's own market, in the app.
  await page.getByTestId("compare-search").fill("bears");
  await page.getByTestId("compare-submit").click();
  await page.getByTestId("open-mantua").click();
  await expect(page.getByRole("heading", { name: "NFL" })).toBeVisible();
});
