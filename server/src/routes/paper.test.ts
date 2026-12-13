/**
 * Task 109 (D-145) — the paper routes on an ephemeral express app with
 * injected deps (no database, no RPC): the first trade opens a portfolio
 * from the wallet snapshot, a closed market is refused, a short paper
 * balance is a typed 400, a reset is audited, and nothing here ever
 * touches a cap ledger or a chain.
 */
import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { createPaperRouter } = await import("./paper.ts");
const { PaperTradeError } = await import("../lib/paper/paper-store.ts");
const { PAPER_QUOTE_NO_SOURCE } = await import("../lib/paper/paper-quote.ts");
type Deps = import("./paper.ts").PaperRouteDeps;
type Quote = import("../lib/paper/paper-quote.ts").PaperQuote;
type View = import("../lib/paper/paper-store.ts").PaperPortfolioView;

const WALLET = "0x00000000000000000000000000000000000000aa";
const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

function tradableQuote(over: Partial<Quote> = {}): Quote {
  return {
    providerEventId: "401",
    outcomeIndex: 0,
    outcomeLabel: "Browns to win",
    matchup: "Steelers at Browns",
    league: "nfl",
    eventStartsAt: "2026-11-08T18:00:00.000Z",
    eventStatus: "scheduled",
    marketId: null,
    direction: "buy",
    amount: 25,
    tradable: { ok: true },
    referencePriceBps: 6200,
    referenceSource: "reference",
    fill: { usdc: 25, contracts: 40.21, feeUsdc: 0.0665, fillPriceBps: 6217 },
    fillSource: "reference",
    priceImpactBps: null,
    depthUsdc: null,
    payoutIfWinUsdc: 40.21,
    note: null,
    quotedAt: "2026-11-08T17:00:00.000Z",
    ...PAPER_QUOTE_NO_SOURCE,
    marketSource: "sportsbook",
    pricingMethod: "indicative",
    ...over,
  };
}

interface Harness {
  deps: Deps;
  created: { userId: string; snapshot: unknown }[];
  placed: unknown[];
  audits: { action: string; outcome: string; params?: unknown; reason?: string }[];
  portfolio: { id: string } | null;
}

function harness(over: Partial<Deps> = {}, startWithPortfolio = false): Harness {
  const h: Harness = {
    created: [],
    placed: [],
    audits: [],
    portfolio: startWithPortfolio ? { id: "pf-1" } : null,
    deps: {} as Deps,
  };
  const view: View = {
    portfolio: {
      id: "pf-1",
      status: "active",
      startingUsdc: 250,
      cashUsdc: 225,
      snapshotSource: "wallet",
      snapshotWalletUsdc: 250,
      createdAt: "2026-11-08T17:00:00.000Z",
    },
    positions: [],
    fills: [],
    analytics: {} as View["analytics"],
  };
  h.deps = {
    resolveUserId: () => Promise.resolve("user-1"),
    walletUsdc: () => Promise.resolve(250),
    quote: () => Promise.resolve(tradableQuote()),
    getActive: () => Promise.resolve(h.portfolio),
    create: (userId, snapshot) => {
      h.created.push({ userId, snapshot });
      h.portfolio = { id: "pf-1" };
      return Promise.resolve(h.portfolio);
    },
    place: (input) => {
      h.placed.push(input);
      return Promise.resolve({
        portfolio: { cashUsdc: "225.000000" } as never,
        position: {
          id: "pos-1",
          contracts: "40.210000",
          costUsdc: "25.000000",
          status: "open",
        } as never,
        fill: {
          id: "fill-1",
          usdc: "25.000000",
          contracts: "40.210000",
          fillPriceBps: 6217,
          fillSource: "reference",
          createdAt: new Date("2026-11-08T17:00:01Z"),
        } as never,
      });
    },
    read: () => Promise.resolve(h.portfolio ? view : null),
    openPosition: () => Promise.resolve(null),
    audit: (entry) => {
      h.audits.push({
        action: entry.action,
        outcome: entry.outcome,
        params: entry.params,
        ...(entry.reason ? { reason: entry.reason } : {}),
      });
      return Promise.resolve();
    },
    ...over,
  };
  return h;
}

function serve(deps: Deps, authed = true): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (authed) {
      req.privyUserId = "did:privy:test-user";
      req.walletAddress = WALLET;
    }
    next();
  });
  app.use(createPaperRouter(deps));
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      const addr = server.address();
      if (addr === null || typeof addr === "string") throw new Error("no ephemeral port");
      resolve(`http://127.0.0.1:${String(addr.port)}`);
    });
  });
}

const post = (origin: string, path: string, body: unknown) =>
  fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("GET /api/paper/portfolio", () => {
  it("is null before the first trade and the view after", async () => {
    const h = harness();
    const origin = await serve(h.deps);
    const none = await fetch(`${origin}/api/paper/portfolio`);
    assert.equal(none.status, 200);
    assert.deepEqual(await none.json(), { portfolio: null });
    h.portfolio = { id: "pf-1" };
    const some = (await (await fetch(`${origin}/api/paper/portfolio`)).json()) as View;
    assert.equal(some.portfolio.startingUsdc, 250);
  });
  it("requires auth", async () => {
    const origin = await serve(harness().deps, false);
    assert.equal((await fetch(`${origin}/api/paper/portfolio`)).status, 401);
  });
});

describe("POST /api/paper/trade", () => {
  it("opens the portfolio from the wallet snapshot on the first trade and records the fill", async () => {
    const h = harness();
    const origin = await serve(h.deps);
    const res = await post(origin, "/api/paper/trade", {
      providerEventId: "401",
      outcomeIndex: 0,
      direction: "buy",
      amount: 25,
      thesis: "Home form.",
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as { fill: { contracts: number }; cashUsdc: number };
    assert.equal(body.fill.contracts, 40.21);
    assert.equal(body.cashUsdc, 225);
    assert.equal(h.created.length, 1);
    assert.deepEqual(h.created[0].snapshot, { walletUsdc: 250, walletAddress: WALLET });
    assert.equal(h.placed.length, 1);
    const placed = h.placed[0] as { actor: string; thesis: string | null; portfolioId: string };
    assert.equal(placed.actor, "user");
    assert.equal(placed.thesis, "Home form.");
    assert.equal(placed.portfolioId, "pf-1");
    const audit = h.audits.find((a) => a.action === "paper_trade");
    assert.equal(audit?.outcome, "success");
  });
  it("does not create a second portfolio when one is active", async () => {
    const h = harness({}, true);
    const origin = await serve(h.deps);
    await post(origin, "/api/paper/trade", { providerEventId: "401", outcomeIndex: 0, amount: 25 });
    assert.equal(h.created.length, 0);
    assert.equal(h.placed.length, 1);
  });
  it("refuses a closed market with a typed 409 and places nothing", async () => {
    const h = harness({
      quote: () =>
        Promise.resolve(
          tradableQuote({
            tradable: {
              ok: false,
              code: "closed",
              reason: "Paper trading is closed for this game — it is final.",
            },
            fill: null,
            fillSource: null,
          }),
        ),
    });
    const origin = await serve(h.deps);
    const res = await post(origin, "/api/paper/trade", {
      providerEventId: "401",
      outcomeIndex: 0,
      amount: 25,
    });
    assert.equal(res.status, 409);
    const body = (await res.json()) as { code: string };
    assert.equal(body.code, "PAPER_CLOSED");
    assert.equal(h.placed.length, 0);
    assert.equal(h.created.length, 0, "a refused trade opens no portfolio");
  });
  it("maps a short paper balance to 400 and audits the failure", async () => {
    const h = harness(
      {
        place: () =>
          Promise.reject(new PaperTradeError("INSUFFICIENT_PAPER_CASH", "Not enough paper cash.")),
      },
      true,
    );
    const origin = await serve(h.deps);
    const res = await post(origin, "/api/paper/trade", {
      providerEventId: "401",
      outcomeIndex: 0,
      amount: 25,
    });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { code: string }).code, "INSUFFICIENT_PAPER_CASH");
    const audit = h.audits.find((a) => a.action === "paper_trade");
    assert.ok(audit);
    assert.equal(audit.outcome, "failure");
    assert.equal(audit.reason, "INSUFFICIENT_PAPER_CASH");
  });
  it("validates the body", async () => {
    const origin = await serve(harness().deps);
    assert.equal(
      (
        await post(origin, "/api/paper/trade", {
          providerEventId: "x",
          outcomeIndex: 2,
          amount: -1,
        })
      ).status,
      400,
    );
  });
});

describe("POST /api/paper/quote", () => {
  it("returns the quote, the open position on that side and the paper cash", async () => {
    const h = harness(
      { openPosition: () => Promise.resolve({ contracts: 12, costUsdc: 7 }) },
      true,
    );
    const origin = await serve(h.deps);
    const res = await post(origin, "/api/paper/quote", {
      providerEventId: "401",
      outcomeIndex: 0,
      direction: "sell",
      amount: 5,
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      quote: Quote;
      position: { contracts: number };
      cashUsdc: number;
    };
    assert.equal(body.quote.fill?.contracts, 40.21);
    assert.equal(body.position.contracts, 12);
    assert.equal(body.cashUsdc, 225);
    assert.equal(h.placed.length, 0, "a quote writes nothing");
    assert.equal(h.audits.length, 0);
  });
});

describe("POST /api/paper/portfolio (reset)", () => {
  it("creates on first call (201) and resets on the next (200), audited each time", async () => {
    const h = harness();
    const origin = await serve(h.deps);
    const first = await post(origin, "/api/paper/portfolio", {});
    assert.equal(first.status, 201);
    const second = await post(origin, "/api/paper/portfolio", {});
    assert.equal(second.status, 200);
    assert.equal(h.created.length, 2);
    const resets = h.audits.filter((a) => a.action === "paper_portfolio_reset");
    assert.equal(resets.length, 2);
    assert.deepEqual(
      resets.map((r) => (r.params as { reset: boolean }).reset),
      [false, true],
    );
  });
});
