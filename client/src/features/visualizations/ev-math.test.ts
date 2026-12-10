/**
 * Task 118 — expected value of a $1 binary contract.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { expectedValue, parseField } from "./ev-math.ts";

void describe("expectedValue", () => {
  void it("matches the specification's fixture: 64¢, 68%, 100 contracts", () => {
    const r = expectedValue({ priceCents: 64, probabilityPct: 68, contracts: 100 });
    assert.deepEqual(r, {
      ok: true,
      result: {
        costUsd: 64,
        payoutIfWinUsd: 100,
        lossIfLoseUsd: 64,
        grossExpectedProfitUsd: 4,
        expectedReturn: 0.0625,
        breakevenPct: 64,
      },
    });
  });

  void it("is negative when the probability is below the price, zero at the price", () => {
    const below = expectedValue({ priceCents: 64, probabilityPct: 60, contracts: 50 });
    assert.ok(below.ok);
    assert.equal(below.result.grossExpectedProfitUsd, -2);
    assert.equal(below.result.expectedReturn, -0.0625);
    const at = expectedValue({ priceCents: 64, probabilityPct: 64, contracts: 50 });
    assert.ok(at.ok);
    assert.equal(at.result.grossExpectedProfitUsd, 0);
  });

  void it("accepts zero contracts and the ends of the probability range", () => {
    const none = expectedValue({ priceCents: 50, probabilityPct: 0, contracts: 0 });
    assert.ok(none.ok);
    assert.equal(none.result.costUsd, 0);
    assert.equal(expectedValue({ priceCents: 50, probabilityPct: 100, contracts: 1 }).ok, true);
  });

  void it("refuses what is out of range and names the field", () => {
    const field = (i: Parameters<typeof expectedValue>[0]) => {
      const r = expectedValue(i);
      return r.ok ? null : r.field;
    };
    assert.equal(field({ priceCents: 0, probabilityPct: 50, contracts: 1 }), "priceCents");
    assert.equal(field({ priceCents: 100, probabilityPct: 50, contracts: 1 }), "priceCents");
    assert.equal(field({ priceCents: Number.NaN, probabilityPct: 50, contracts: 1 }), "priceCents");
    assert.equal(field({ priceCents: 64, probabilityPct: 101, contracts: 1 }), "probabilityPct");
    assert.equal(
      field({ priceCents: 64, probabilityPct: Number.NaN, contracts: 1 }),
      "probabilityPct",
    );
    assert.equal(field({ priceCents: 64, probabilityPct: 68, contracts: -1 }), "contracts");
    assert.equal(field({ priceCents: 64, probabilityPct: 68, contracts: 1_000_001 }), "contracts");
  });
});

void describe("parseField", () => {
  void it("reads plain numbers and nothing else", () => {
    assert.equal(parseField(" 64.5 "), 64.5);
    assert.equal(parseField("100"), 100);
    assert.equal(parseField("64,5"), 64.5);
    assert.equal(parseField(".5"), 0.5);
    assert.equal(parseField("64."), 64);
    assert.ok(Number.isNaN(parseField(".")));
    assert.ok(Number.isNaN(parseField("1,000.5")));
    // A thousands comma is never read as "1".
    assert.ok(Number.isNaN(parseField("1,000")));
    assert.equal(parseField("64,25"), 64.25);
    assert.ok(Number.isNaN(parseField("")));
    assert.ok(Number.isNaN(parseField("64¢")));
    assert.ok(Number.isNaN(parseField("-3")));
    assert.ok(Number.isNaN(parseField("1e3")));
  });
});
