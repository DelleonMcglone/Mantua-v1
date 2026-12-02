import { strict as assert } from "node:assert";
import { test } from "node:test";
import { paperTiles, positionStatusLine, splitPositions } from "./paper-portfolio-core.ts";
import type { PaperPositionWire } from "./use-paper-portfolio.ts";

const pos = (over: Partial<PaperPositionWire>): PaperPositionWire => ({
  id: "p",
  providerEventId: "1",
  league: "nfl",
  outcomeIndex: 0,
  outcomeLabel: "Browns to win",
  eventStartsAt: "2026-11-08T18:00:00.000Z",
  marketId: null,
  contracts: 40,
  costUsdc: 25,
  entryPriceBps: 6250,
  status: "open",
  realizedPnlUsdc: 0,
  won: null,
  settlementUsdc: null,
  settledAt: null,
  markBps: 7000,
  markSource: "reference",
  markValueUsdc: 28,
  unrealizedPnlUsdc: 3,
  payoutIfWinUsdc: 40,
  ...over,
});

test("tiles carry the sign in the tone and never show a bare minus for zero", () => {
  const tiles = paperTiles({
    startingUsdc: 250,
    cashUsdc: 204,
    equityUsdc: 238,
    realizedPnlUsdc: -15,
    unrealizedPnlUsdc: 0,
    returnPct: -4.8,
    winRate: 50,
    wins: 1,
    losses: 1,
    voided: 1,
    maxDrawdownUsdc: 30,
  });
  const by = Object.fromEntries(tiles.map((t) => [t.label, t]));
  assert.equal(by["Equity"].value, "$238.00 (-4.8%)");
  assert.equal(by["Equity"].tone, "down");
  assert.equal(by["Realized (simulated)"].value, "−$15.00");
  assert.equal(by["Open P&L (simulated)"].value, "+$0.00");
  assert.equal(by["Open P&L (simulated)"].tone, "neutral");
  assert.equal(by["Record"].value, "1-1 · 1 void · 50%");
});

test("status lines say entry and mark while open, the result once done", () => {
  assert.equal(positionStatusLine(pos({})), "entry 62.5¢ · mark 70.0¢ (line)");
  assert.equal(
    positionStatusLine(pos({ markBps: null, markSource: null })),
    "entry 62.5¢ · unmarked",
  );
  assert.equal(
    positionStatusLine(pos({ status: "settled", won: true, realizedPnlUsdc: 15 })),
    "won · +$15.00",
  );
  assert.equal(positionStatusLine(pos({ status: "voided", realizedPnlUsdc: -5 })), "void · −$5.00");
  assert.equal(
    positionStatusLine(pos({ status: "closed", realizedPnlUsdc: 2.5 })),
    "closed · +$2.50",
  );
});

test("open and done split on status and a non-zero balance", () => {
  const rows = [
    pos({ id: "a" }),
    pos({ id: "b", status: "settled", contracts: 0 }),
    pos({ id: "c", contracts: 0, status: "closed" }),
  ];
  const s = splitPositions(rows);
  assert.deepEqual(
    s.open.map((r) => r.id),
    ["a"],
  );
  assert.deepEqual(
    s.done.map((r) => r.id),
    ["b", "c"],
  );
});
