import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { micro, text } from "../pnl/dec.ts";
import { exactBook } from "./book.ts";
import { preTradeChecks, type PreTradeContext } from "./checks.ts";
import { C, FEES, T0 } from "./engine-fake.ts";
import type { OrderRequest } from "./types.ts";

const ctx = (over: Partial<PreTradeContext> = {}): PreTradeContext => ({
  t: T0,
  mode: "live_paper",
  account: {
    mode: "live_paper",
    archived: false,
    cash: micro("1000"),
    reserved: 0n,
    held: 0n,
    selling: 0n,
    buying: 0n,
  },
  spec: {
    complete: true,
    missing: [],
    tickSize: micro("0.01"),
    minOrder: micro("5"),
    maxOrder: null,
    positionLimit: null,
  },
  status: "open",
  book: exactBook([["0.49", "100"]], [["0.50", "100"]]),
  fees: { ok: true, params: FEES, version: 1 },
  risk: [],
  exposure: { ok: true, reasons: [] },
  preview: { required: false, reasons: [] },
  ...over,
});
const req = (over: Partial<OrderRequest> = {}): OrderRequest => ({
  accountId: "a",
  contractId: C,
  side: "buy",
  kind: "limit",
  quantity: micro("100"),
  limitPrice: micro("0.50"),
  tif: "GTC",
  expiresAt: null,
  links: null,
  previewId: null,
  ...over,
});

describe("pre-trade checks", () => {
  it("passes a valid order and reserves its worst cost with the taker fee", () => {
    const r = preTradeChecks(req(), ctx());
    assert.deepEqual(r.reasons, []);
    assert.equal(text(r.reserve), "51.250000"); // 100 × 0.50 + 100 × 0.05 × 0.25
  });
  it("returns every failing reason, not just the first", () => {
    const r = preTradeChecks(
      req({ limitPrice: micro("0.505"), quantity: micro("2") }),
      ctx({
        status: "paused",
        spec: {
          complete: false,
          missing: ["edge.tie"],
          tickSize: micro("0.01"),
          minOrder: micro("5"),
          maxOrder: null,
          positionLimit: null,
        },
      }),
    );
    assert.deepEqual(r.reasons, [
      "contract spec incomplete: edge.tie",
      "market not open (paused)",
      "the limit price is not on the tick size",
      "below the venue's minimum order",
    ]);
  });
  it("refuses prices outside one tick from 0 and 1, and accepts 1¢ and 99¢", () => {
    assert.ok(
      preTradeChecks(req({ limitPrice: micro("1") }), ctx()).reasons.includes(
        "the limit price is outside the tradable range",
      ),
    );
    assert.ok(preTradeChecks(req({ limitPrice: micro("0.01") }), ctx()).ok);
    assert.ok(preTradeChecks(req({ limitPrice: micro("0.99") }), ctx()).ok);
  });
  it("refuses unknown tick size or minimum order, and above the maximum or position limit", () => {
    const spec = {
      complete: true,
      missing: [],
      tickSize: null,
      minOrder: null,
      maxOrder: micro("50"),
      positionLimit: micro("60"),
    };
    assert.deepEqual(preTradeChecks(req(), ctx({ spec })).reasons, [
      "tick size unknown",
      "minimum order unknown",
      "above the venue's maximum order",
      "above the venue's position limit",
    ]);
  });
  it("rejects on the risk policy's stop and on check_exposure, with their reasons", () => {
    const r = preTradeChecks(
      req(),
      ctx({
        risk: [
          { response: "stop_actionable", because: "drawdown 31% passed 30%" },
          { response: "reduce_kelly", because: "drawdown 31% passed 10%" },
        ],
        exposure: { ok: false, reasons: ["maxPctPerGame (g1): 40 of 30 dollars"] },
      }),
    );
    assert.deepEqual(r.reasons, [
      "risk policy: drawdown 31% passed 30%",
      "check_exposure: maxPctPerGame (g1): 40 of 30 dollars",
    ]);
    assert.deepEqual(r.warnings, ["risk policy reduce_kelly: drawdown 31% passed 10%"]);
  });
  it("rejects when the risk status or exposure check cannot be read", () => {
    assert.deepEqual(preTradeChecks(req(), ctx({ risk: null, exposure: null })).reasons, [
      "risk status unavailable",
      "check_exposure unavailable",
    ]);
  });
  it("a sell is not stopped by the risk policy but cannot sell what is not held", () => {
    const stop = { risk: [{ response: "stop_actionable", because: "x" }] };
    assert.deepEqual(preTradeChecks(req({ side: "sell" }), ctx(stop)).reasons, [
      "sells more than the account holds (no short sales)",
    ]);
    const holding = ctx({
      ...stop,
      account: {
        mode: "live_paper",
        archived: false,
        cash: 0n,
        reserved: 0n,
        held: micro("100"),
        selling: 0n,
        buying: 0n,
      },
    });
    assert.ok(preTradeChecks(req({ side: "sell" }), holding).ok);
  });
  it("rejects without enough paper capital after what working orders reserve", () => {
    const a = {
      mode: "live_paper" as const,
      archived: false,
      cash: micro("100"),
      reserved: micro("60"),
      held: 0n,
      selling: 0n,
      buying: 0n,
    };
    assert.deepEqual(preTradeChecks(req(), ctx({ account: a })).reasons, [
      "not enough paper capital",
    ]);
  });
  it("counts working buys against the venue's position limit, and says what outstanding orders take", () => {
    const c = ctx({ exposure: { ok: true, reasons: [], outstandingUsd: 144.55 } });
    const spec = { ...c.spec, positionLimit: micro("300") } as typeof c.spec;
    const account = { ...c.account, held: micro("100"), buying: micro("101") } as typeof c.account;
    assert.deepEqual(preTradeChecks(req(), { ...c, spec, account }).reasons, [
      "above the venue's position limit",
    ]);
    const fits = { ...account, buying: micro("100") } as typeof c.account;
    const r = preTradeChecks(req(), { ...c, spec, account: fits });
    assert.deepEqual(
      [r.reasons, r.warnings],
      [
        [],
        [
          "buy orders not yet filled count against the limits: 144.55 dollars across the paper accounts",
        ],
      ],
    );
  });
  it("keeps live paper and replay apart, and refuses an archived account", () => {
    const a = {
      mode: "replay" as const,
      archived: true,
      cash: micro("1000"),
      reserved: 0n,
      held: 0n,
      selling: 0n,
      buying: 0n,
    };
    assert.deepEqual(preTradeChecks(req(), ctx({ account: a })).reasons, [
      "the paper account is archived (reset): orders go to its replacement",
      "the account is a replay account, not live_paper",
    ]);
  });
  it("puts Task 028's preview requirement first, with its reasons", () => {
    const r = preTradeChecks(
      req(),
      ctx({ preview: { required: true, reasons: ["the trade preview was not confirmed"] } }),
    );
    assert.deepEqual(r.reasons, ["the trade preview was not confirmed"]);
    assert.ok(preTradeChecks(req(), ctx({ preview: { required: true, reasons: [] } })).ok);
  });
  it("checks the order's own fields", () => {
    assert.deepEqual(preTradeChecks(req({ kind: "market", tif: "GTC" }), ctx()).reasons, [
      "a market order has no limit price",
      "a market order is IOC or FOK",
    ]);
    assert.deepEqual(preTradeChecks(req({ tif: "GTD", expiresAt: T0 - 1 }), ctx()).reasons, [
      "GTD needs a future expiry",
    ]);
    assert.deepEqual(
      preTradeChecks(req({ kind: "market", limitPrice: null, tif: "IOC" }), ctx({ book: null }))
        .reasons,
      ["no order book to price a market order"],
    );
  });
});
