import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  paperBlockerCopy,
  paperReadiness,
  paperReviewLines,
  paperSourceLabel,
  paperSourceLine,
  paperTradeBody,
  type PaperQuoteWire,
} from "./paper-ticket-core.ts";

const quote = (over: Partial<PaperQuoteWire> = {}): PaperQuoteWire => ({
  providerEventId: "401",
  outcomeIndex: 0,
  outcomeLabel: "Browns to win",
  matchup: "Steelers at Browns",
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
  ...over,
});

test("review lines name the price source and omit impact on a reference fill", () => {
  const lines = paperReviewLines(quote());
  assert.deepEqual(
    lines.map((l) => l.label),
    ["Paper position", "Fill price", "Fee (simulated)", "Total"],
  );
  assert.equal(lines[1]?.value, "62.2¢ · reference line, indicative");
  assert.equal(lines[3]?.value, "$25.00");
});

test("a pool fill shows its price impact; a sell shows what you get", () => {
  const lines = paperReviewLines(
    quote({
      fillSource: "pool",
      priceImpactBps: 250,
      direction: "sell",
      fill: { usdc: 6.1, contracts: 10, feeUsdc: 0.016, fillPriceBps: 6100 },
    }),
  );
  assert.deepEqual(
    lines.map((l) => l.label),
    ["Selling", "Fill price", "Price impact", "Fee (simulated)", "You get (paper)"],
  );
  assert.equal(lines[2]?.value, "2.50%");
  assert.equal(lines[4]?.value, "$6.10");
});

test("readiness: login → waiting → closed/short → ready", () => {
  assert.equal(
    paperReadiness({ authenticated: false, quote: null, cashUsdc: null, heldContracts: null }),
    "login",
  );
  assert.equal(
    paperReadiness({ authenticated: true, quote: null, cashUsdc: 100, heldContracts: null }),
    "waiting",
  );
  assert.equal(
    paperReadiness({
      authenticated: true,
      quote: quote({ tradable: { ok: false, code: "closed", reason: "final" }, fill: null }),
      cashUsdc: 100,
      heldContracts: null,
    }),
    "closed",
  );
  assert.equal(
    paperReadiness({ authenticated: true, quote: quote(), cashUsdc: 10, heldContracts: null }),
    "short",
  );
  assert.equal(
    paperReadiness({ authenticated: true, quote: quote(), cashUsdc: null, heldContracts: null }),
    "ready",
    "no portfolio yet: the first trade opens one, cash never blocks it",
  );
  assert.equal(
    paperReadiness({ authenticated: true, quote: quote(), cashUsdc: 25, heldContracts: null }),
    "ready",
  );
  const sell = quote({
    direction: "sell",
    fill: { usdc: 6, contracts: 10, feeUsdc: 0, fillPriceBps: 6000 },
  });
  assert.equal(
    paperReadiness({ authenticated: true, quote: sell, cashUsdc: 0, heldContracts: 4 }),
    "short",
  );
  assert.equal(
    paperReadiness({ authenticated: true, quote: sell, cashUsdc: 0, heldContracts: 10 }),
    "ready",
  );
});

test("blocker copy says why", () => {
  assert.equal(
    paperBlockerCopy(
      "closed",
      quote({ tradable: { ok: false, code: "closed", reason: "It is final." }, fill: null }),
      null,
      null,
    ),
    "It is final.",
  );
  assert.match(paperBlockerCopy("short", quote(), 10, null) ?? "", /Not enough paper cash/);
  assert.equal(paperBlockerCopy("ready", quote(), 100, null), null);
});

test("the request body rounds to the USDC grid and rejects nonsense", () => {
  assert.deepEqual(
    paperTradeBody({
      providerEventId: "401",
      outcomeIndex: 1,
      direction: "buy",
      amount: "25.1234567",
    }),
    {
      providerEventId: "401",
      outcomeIndex: 1,
      direction: "buy",
      amount: 25.123457,
    },
  );
  assert.equal(
    paperTradeBody({ providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: "0" }),
    null,
  );
  assert.equal(
    paperTradeBody({ providerEventId: "401", outcomeIndex: 0, direction: "buy", amount: "abc" }),
    null,
  );
});

test("a venue fill names the venue beside the price, and its note explains the source", () => {
  const q = quote({
    fillSource: "venue",
    marketSource: "kalshi",
    sourceNote: "There is no active Mantua market for this game. Simulated at Kalshi's best ask.",
  });
  assert.equal(paperReviewLines(q)[1]?.value, "62.2¢ · Kalshi price");
  assert.match(paperSourceLine(q), /no active Mantua market/);
  assert.equal(paperSourceLabel("venue", "polymarket"), "Polymarket price");
  assert.match(paperSourceLine(quote()), /indicative only/);
});
