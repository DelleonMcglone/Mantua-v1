import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { micro } from "../pnl/dec.ts";
import { exactBook } from "./book.ts";
import { C, SETTINGS, T0 } from "./engine-fake.ts";
import { advantage, optimismCheck, type FillEvidence } from "./optimism.ts";
import { paperVsLive, type ComparableFill } from "./paper-vs-live.ts";

const ev = (over: Partial<FillEvidence>): FillEvidence => ({
  kind: "market",
  venue: "polymarket",
  label: "adequate",
  contractId: C,
  side: "buy",
  price: micro("0.50"),
  quantity: micro("100"),
  at: T0,
  queueAhead: null,
  laterBook: exactBook([["0.49", "100"]], [["0.52", "100"]]),
  trades: [],
  ...over,
});

describe("the optimism check", () => {
  it("a taker fill's advantage is the later book's price for the same size less the paper price", () => {
    assert.equal(advantage(ev({}))?.perContract, micro("0.02"));
    assert.equal(advantage(ev({ side: "sell", price: micro("0.50") }))?.perContract, micro("0.01"));
    assert.equal(advantage(ev({ quantity: micro("500") })), null); // the later book cannot fill it: no evidence
  });
  it("a resting fill is supported by trades through it, or at it beyond the queue ahead", () => {
    const rest = { kind: "resting" as const, price: micro("0.48") };
    assert.deepEqual(
      advantage(ev({ ...rest, trades: [{ price: micro("0.47"), size: micro("100") }] })),
      { perContract: 0n, supported: true },
    );
    const queued = ev({
      ...rest,
      queueAhead: micro("80"),
      trades: [{ price: micro("0.48"), size: micro("150") }],
    });
    // 150 at the limit, 80 of it ahead of us: 70 for a 100 fill → unsupported; the ask was 0.52 at the horizon
    assert.deepEqual(advantage(queued), { perContract: micro("0.04"), supported: false });
  });
  it("reports by order type, venue, size and liquidity; withholds the verdict below the minimum", () => {
    const r = optimismCheck([ev({}), ev({ kind: "resting", price: micro("0.48") })], SETTINGS);
    assert.equal(r.all.withEvidence, 2);
    assert.equal(r.all.meanAdvantagePerContract, 0.03);
    assert.match(r.verdict, /too few fills/);
    assert.deepEqual(
      r.rows.map((x) => x.group),
      [
        "order type: market",
        "order type: resting",
        "venue: polymarket",
        "size: 10–100",
        "liquidity: adequate",
      ],
    );
  });
  it("flags settings as optimistic over the threshold, as a proposal", () => {
    const r = optimismCheck(
      Array.from({ length: 30 }, () => ev({})),
      SETTINGS,
    );
    assert.match(r.verdict, /^optimistic: propose a more conservative settings version/);
    const fair = optimismCheck(
      Array.from({ length: 30 }, () => ev({ price: micro("0.52") })),
      SETTINGS,
    );
    assert.equal(fair.verdict, "not optimistic at the threshold");
  });
});
describe("paper vs live", () => {
  const f = (over: Partial<ComparableFill>): ComparableFill => ({
    contractId: C,
    side: "buy",
    at: T0,
    quantity: micro("100"),
    price: micro("0.50"),
    fee: micro("1.25"),
    kind: "market",
    ...over,
  });
  it("measures nothing before live fills exist", () => {
    assert.equal(
      paperVsLive([f({})], []).status,
      "no live fills yet: the comparison starts when live execution records fills",
    );
  });
  it("matches each live fill with the nearest similar paper fill and reports the gap per contract", () => {
    const r = paperVsLive(
      [f({}), f({ at: T0 + 2_000_000 })],
      [f({ at: T0 + 60_000, price: micro("0.51"), fee: micro("1.5") })],
    );
    assert.equal(r.matched, 1);
    assert.equal(r.rows[0].meanGapPerContract, 0.0125); // 0.01 price + 0.0025 fee a contract
  });
});
