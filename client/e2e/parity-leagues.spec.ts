import { expect, test, type Page } from "@playwright/test";
import { launchApp, marketTeams, mockApi, signIn } from "./harness.ts";

/**
 * D-183 — every league in season is traded the way the NFL is: open the
 * league, tap a price, pick an amount, Confirm, and the trade is built for
 * that league's game. A soccer game has a third side, the Draw. The
 * leagues between seasons (WNBA, MLB, MLS in these fixtures) have no game
 * to trade, and the Champions League is between rounds.
 */
const NAV: Record<string, string> = { nba: "NBA", nhl: "NHL", ncaaf: "NCAAF" };
const COLLEGE: Record<string, string> = { ncaam: "Men", ncaaw: "Women" };
const SOCCER: Record<string, string> = {
  epl: "Premier League",
  laliga: "La Liga",
  bundesliga: "Bundesliga",
  seriea: "Serie A",
  ligue1: "Ligue 1",
  ligamx: "Liga MX",
  uel: "Europa League",
};

async function openLeague(page: Page, league: string) {
  const nav = page.getByRole("navigation", { name: "Leagues" });
  const name = NAV[league];
  if (name) {
    await nav.getByRole("button", { name, exact: true }).click();
  } else if (COLLEGE[league]) {
    await nav.getByRole("button", { name: "NCAAB", exact: true }).click();
    await page
      .getByRole("group", { name: "Men's or women's basketball" })
      .getByRole("button", { name: COLLEGE[league], exact: true })
      .click();
  } else {
    await nav.getByRole("button", { name: "Soccer", exact: true }).click();
    await page
      .getByRole("list", { name: "Soccer leagues" })
      .getByRole("button", { name: new RegExp(SOCCER[league] ?? league) })
      .click();
  }
  await expect(page.getByTestId("schedule-page")).toBeVisible();
}

for (const league of [...Object.keys(NAV), ...Object.keys(COLLEGE), ...Object.keys(SOCCER)]) {
  const soccer = league in SOCCER;
  test(`${league}: a price on the row opens the ticket and executes a trade`, async ({ page }) => {
    const { state } = await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
    await launchApp(page);
    await signIn(page);
    await openLeague(page, league);

    // The game still to be played: its home side is the third team.
    const home = marketTeams(league)[2]?.[0] ?? "";
    const game = page.getByTestId("schedule-game").filter({ hasText: home }).first();
    await expect(game.locator("[data-source='market']")).toBeVisible();
    await expect(game.locator("[data-price-side='0']")).toContainText(soccer ? "47¢" : "62¢");
    await expect(game.getByTestId("draw-row")).toHaveCount(soccer ? 1 : 0);

    await game.locator("[data-price-side='1']").click();
    const ticket = page.getByTestId("trade-ticket");
    await expect(ticket.locator("[data-side]")).toHaveCount(soccer ? 3 : 2);
    await expect(ticket.locator("[data-side='1']")).toHaveAttribute("aria-pressed", "true");
    if (soccer) {
      await ticket.locator("[data-side='2']").click();
      await expect(ticket.locator("[data-side='2']")).toHaveAttribute("aria-pressed", "true");
    }
    await ticket.locator("[data-preset='25']").click();
    await page.getByTestId("confirm").click();
    await expect(page.getByTestId("trade-executed")).toBeVisible({ timeout: 20_000 });
    expect(state.built.at(-1)).toEqual({
      providerEventId: `${league}-2`,
      outcomeIndex: soccer ? 2 : 1,
      direction: "buy",
    });
  });
}

test("a Draw alert's link opens the Premier League game on the Draw", async ({ page }) => {
  await mockApi(page, { scheduleMarkets: true, termsAccepted: true });
  const startsAt = Math.floor(Date.now() / 1000);
  await page.goto(`/?open=market&league=epl&event=epl-2&side=2&starts=${String(startsAt)}`);
  await expect(page.getByTestId("schedule-page")).toBeVisible();
  const ticket = page.getByTestId("trade-ticket");
  await expect(ticket.locator("[data-side='2']")).toHaveAttribute("aria-pressed", "true");
  await expect(ticket).toContainText("Liverpool v Everton");
});
