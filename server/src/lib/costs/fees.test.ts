import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fillFee, orderFee, roundFee } from "./fees.ts";
import { fileVersions, paramsFor, scheduleAt } from "./schedule.ts";

const versions = fileVersions("polymarket");
const at = (iso: string) => scheduleAt(versions, Date.parse(iso));
const sports = (iso: string) => {
  const v = at(iso);
  const p = v ? paramsFor(v, "sports_fees_v3") : null;
  if (!p?.ok) throw new Error("no sports schedule");
  return p.params;
};
const NOW = "2026-11-22T12:00:00Z";

void describe("Polymarket fee formula (Task 016; hand-computed from the cited schedule)", () => {
  void it("the docs' own examples at 100 shares: $1.25 at 0.50, $0.45 at 0.10, symmetric at 0.90", () => {
    const p = sports(NOW);
    assert.equal(fillFee(p, 100, 0.5, "taker"), 1.25);
    assert.equal(fillFee(p, 100, 0.1, "taker"), 0.45);
    assert.equal(fillFee(p, 100, 0.9, "taker"), 0.45);
  });
  void it("near 1¢ and 99¢: 100 × 0.05 × 0.01 × 0.99 = 0.0495 (the docs' table shows it as $0.05)", () => {
    assert.equal(fillFee(sports(NOW), 100, 0.01, "taker"), 0.0495);
    assert.equal(fillFee(sports(NOW), 100, 0.99, "taker"), 0.0495);
  });
  void it("rounds to 5 decimals; under 0.00001 is not charged", () => {
    const p = sports(NOW);
    assert.equal(fillFee(p, 7, 0.37, "taker"), 0.08159); // 7 × 0.05 × 0.37 × 0.63 = 0.081585
    assert.equal(roundFee(0.000004, p), 0);
    assert.equal(roundFee(0.00001, p), 0.00001);
  });
  void it("makers pay nothing", () => {
    assert.equal(fillFee(sports(NOW), 100, 0.5, "maker"), 0);
  });
  void it("an order's fee is the sum over its fills, each at its own price", () => {
    const fills = [
      { price: 0.42, native: "0.42", contracts: 3, usd: 1.26 },
      { price: 0.45, native: "0.45", contracts: 7, usd: 3.15 },
    ];
    // 3 × 0.05 × 0.42 × 0.58 = 0.03654; 7 × 0.05 × 0.45 × 0.55 = 0.086625 → 0.08663 (5 dp)
    assert.equal(orderFee(sports(NOW), fills, "taker"), 0.12317);
  });
});

void describe("fee schedule versions and as_of lookup", () => {
  void it("the version in force at as_of, never a later one", () => {
    assert.equal(at("2026-11-20T23:58:59Z")?.version, 1);
    assert.equal(at("2026-11-20T23:59:00Z")?.version, 2);
    assert.equal(at("2026-09-01T00:00:00Z")?.version, 1);
  });
  void it("before the first recorded version there is no schedule (no look-ahead)", () => {
    assert.equal(at("2026-07-09T23:59:59Z"), null);
  });
  void it("every version cites its sources and its retrieval time", () => {
    for (const v of versions) {
      assert.ok(
        v.sources.length > 0 &&
          v.sources.every((s) => s.url.startsWith("https://") && s.says.length > 0),
      );
      assert.ok(Number.isFinite(v.retrievedAt) && Number.isFinite(v.validFrom));
    }
  });
  void it("an unknown fee type or an undocumented exponent is refused, not guessed", () => {
    const v = at(NOW);
    assert.ok(v);
    assert.deepEqual(paramsFor(v, "crypto_fees_v9"), {
      ok: false,
      reason: "no fee rules for fee type crypto_fees_v9",
    });
    const odd = { ...v, feeTypes: { x: { ...sports(NOW), exponent: 2 } } };
    assert.equal(paramsFor(odd, "x").ok, false);
    assert.equal(paramsFor(v, null).ok, false);
  });
  void it("a venue without a schedule file has no versions", () => {
    assert.deepEqual(fileVersions("no-such-venue"), []);
  });
  void it("Kalshi's stored schedule reads like Polymarket's (taker 7%, maker 1.75%)", () => {
    const v = scheduleAt(fileVersions("kalshi"), Date.parse("2026-12-07T00:00:00Z"));
    assert.ok(v);
    const fp = paramsFor(v, "quadratic_with_maker_fees");
    assert.equal(fp.ok, true);
    assert.equal(fp.params.takerRate, 0.07);
    assert.equal(fp.params.makerRate, 0.0175);
  });
});
