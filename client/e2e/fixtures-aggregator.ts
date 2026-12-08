/**
 * Beta iteration 1 — canned bodies for the market aggregator spec, in the
 * wire shapes of `GET /api/markets/aggregate` and its history read.
 */
import type { Page, Route } from "@playwright/test";

const fee = (
  rule: string,
  source: string,
  caveat: string | null = null,
  rateSource: string | null = null,
) => ({
  rule,
  sources: [source],
  scheduleVersion: 1,
  ratesConfirmed: caveat === null,
  rateSource,
  caveat,
});

const NOW = new Date().toISOString();

function comparison(team: "bears" | "jaguars", stakeUsd: number, thin: boolean) {
  const bears = team === "bears";
  const scale = stakeUsd / 100;
  return {
    providerEventId: "401772900",
    matchup: "Jacksonville Jaguars @ Chicago Bears",
    kickoffUtc: "2026-12-13T18:00:00.000Z",
    kickoffEastern: "Sun 2026-12-13 13:00 EST",
    phase: "pregame",
    team: bears ? "Chicago Bears" : "Jacksonville Jaguars",
    opponent: bears ? "Jacksonville Jaguars" : "Chicago Bears",
    side: bears ? "home" : "away",
    sideReason: "named in the search",
    historyPath: `/api/markets/aggregate/history?providerEventId=401772900&side=${bears ? "home" : "away"}`,
    platforms: [
      {
        platform: "mantua",
        label: "Mantua",
        status: "ok",
        marketTitle: "Chicago Bears to win",
        marketId: "0xm0",
        url: "https://mantua.ai/?open=market&league=nfl&event=401772900&side=0",
        priceBps: bears ? 6100 : 3900,
        priceBasis: "Mantua's pool price at the last capture",
        bidBps: null,
        askBps: null,
        spreadBps: null,
        liquidityUsd: 7810.25,
        volume: { value: 61, unit: "usd", window: "24h" },
        urlKind: "market",
        priceAsOf: NOW,
        priceAsOfBasis: "capture",
        live: false,
        fee: fee("Pool fee = contracts × rate × price × (1 − price).", "Mantua's pool contract"),
        cost: {
          available: true,
          stakeUsd,
          contracts: 162 * scale,
          priceUsed: 0.6167,
          priceBasis: "pool quote",
          notionalUsd: 99.91 * scale,
          feeUsd: 0.095 * scale,
          totalUsd: stakeUsd,
          effectivePrice: 0.6173,
          note: "Mantua's pool quote for this exact stake.",
        },
        notes: [],
      },
      thin
        ? {
            platform: "polymarket",
            label: "Polymarket",
            status: "no_market",
            note: "No market found on Polymarket for this game.",
          }
        : {
            platform: "polymarket",
            label: "Polymarket",
            status: "ok",
            marketTitle: "Jaguars vs. Bears",
            marketId: "nfl-jax-chi-2026-12-13",
            url: "https://polymarket.com/event/nfl-jax-chi-2026-12-13",
            priceBps: bears ? 6050 : 3950,
            priceBasis: "Polymarket's quoted price (book mid)",
            bidBps: bears ? 6000 : 3900,
            askBps: bears ? 6100 : 4000,
            spreadBps: 100,
            liquidityUsd: 45_000,
            volume: { value: 120_000, unit: "usd", window: "all time" },
            urlKind: "market",
            priceAsOf: NOW,
            priceAsOfBasis: "read",
            live: false,
            fee: fee(
              "Taker fee = contracts × 5% × price × (1 − price), rounded to 5 decimals.",
              "https://docs.polymarket.com/trading/fees",
            ),
            cost: {
              available: true,
              stakeUsd,
              contracts: 163.93 * scale,
              priceUsed: 0.61,
              priceBasis: "ask",
              notionalUsd: 100 * scale,
              feeUsd: 1.95 * scale,
              totalUsd: 101.95 * scale,
              effectivePrice: 0.6219,
              note: "The fee is added on top of the stake's contracts.",
            },
            notes: [],
          },
      thin
        ? {
            platform: "kalshi",
            label: "Kalshi",
            status: "unavailable",
            note: "Kalshi could not be read just now. Its price is unavailable, not estimated.",
          }
        : {
            platform: "kalshi",
            label: "Kalshi",
            status: "ok",
            marketTitle: "JAC at CHI (2026-12-13)",
            marketId: "KXNFLGAME-26DEC13JACCHI",
            url: "https://kalshi.com/markets/kxnflgame",
            priceBps: bears ? 6150 : 3850,
            priceBasis: "mid of this team's own yes bid and ask on Kalshi",
            bidBps: bears ? 6100 : 3800,
            askBps: bears ? 6200 : 3900,
            spreadBps: 100,
            liquidityUsd: null,
            volume: { value: 80_000, unit: "contracts", window: "all time" },
            urlKind: "listing",
            priceAsOf: NOW,
            priceAsOfBasis: "read",
            live: false,
            fee: fee(
              "Not confirmed (the rates were not read first-hand from Kalshi's fee schedule). As recorded: Taker fee = contracts × 7% × price × (1 − price), rounded up to the next cent.",
              "https://api.elections.kalshi.com/trade-api/v2/series/KXNFLGAME",
              "rates read from a search extract of the official PDF",
              "https://kalshi.com/docs/kalshi-fee-schedule.pdf",
            ),
            cost: {
              available: true,
              stakeUsd,
              contracts: 161 * scale,
              priceUsed: 0.62,
              priceBasis: "ask",
              notionalUsd: 99.82 * scale,
              feeUsd: 2.66 * scale,
              totalUsd: 102.48 * scale,
              effectivePrice: 0.6365,
              note: "Whole contracts only. The fee is charged on top, so the total is over the stake.",
            },
            notes: [],
          },
    ],
  };
}

function history(side: string) {
  const points = (base: number) =>
    [0, 1, 2, 3].map((i) => ({
      t: new Date(Date.parse("2026-12-06T12:00:00Z") + i * 3_600_000).toISOString(),
      price: base + i * 0.005,
    }));
  return {
    status: "ok",
    providerEventId: "401772900",
    matchup: "Jacksonville Jaguars @ Chicago Bears",
    team: side === "home" ? "Chicago Bears" : "Jacksonville Jaguars",
    side,
    checkedAt: NOW,
    series: [
      {
        platform: "mantua",
        label: "Mantua",
        status: "ok",
        basis: "pool",
        source: "Mantua",
        points: points(0.6),
      },
      {
        platform: "polymarket",
        label: "Polymarket",
        status: "ok",
        basis: "hourly",
        source: "Polymarket",
        points: points(0.595),
      },
      {
        platform: "kalshi",
        label: "Kalshi",
        status: "unavailable",
        note: "Kalshi did not return its price history. Its history is unavailable, not estimated.",
      },
    ],
    notes: ["Each series holds only the points its platform returned."],
  };
}

export const CSV_BODY =
  "timestamp,platform,team,price\n2026-12-06T12:00:00.000Z,mantua,Chicago Bears,0.6\n";

const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

/** Answer the aggregator's reads; returns the searches the page made. */
export async function mockAggregator(page: Page): Promise<{ searches: URLSearchParams[] }> {
  const searches: URLSearchParams[] = [];
  await page.route("**/api/markets/aggregate?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    searches.push(params);
    const q = (params.get("q") ?? "").toLowerCase();
    const stakeUsd = Number(params.get("stake") ?? "100");
    if (!q.includes("bears") && !q.includes("jaguars")) {
      return json(route, {
        status: "no_match",
        query: q,
        league: "nfl",
        note: "No upcoming or live NFL game matches that search.",
      });
    }
    const jaguarsFirst =
      q.includes("jaguars") && (!q.includes("bears") || q.indexOf("jaguars") < q.indexOf("bears"));
    return json(route, {
      status: "ok",
      query: q,
      league: "nfl",
      stakeUsd,
      checkedAt: NOW,
      results: [comparison(jaguarsFirst ? "jaguars" : "bears", stakeUsd, q.includes("thin"))],
      notes: ["Every row is the same team to win. Prices are references, not an edge."],
    });
  });
  await page.route("**/api/markets/aggregate/history?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("format") === "csv") {
      return route.fulfill({
        status: 200,
        contentType: "text/csv; charset=utf-8",
        headers: { "Content-Disposition": 'attachment; filename="mantua-price-history.csv"' },
        body: CSV_BODY,
      });
    }
    return json(route, history(params.get("side") ?? "home"));
  });
  return { searches };
}
