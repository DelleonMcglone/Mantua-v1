import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { kalshiPermit, type KalshiAuthorization } from "./gate.ts";

const GRANTED: KalshiAuthorization = {
  authorized: true,
  grantedOn: "2027-01-05",
  covers: ["storage", "internal_benchmarking"],
  reference: "Kalshi letter 2027-01-05",
};

void describe("the Kalshi gate (D-164 item 4)", () => {
  void it("the committed record holds no authorization, so the switch alone opens nothing", () => {
    const r = kalshiPermit({ KALSHI_RECORDING: "1" });
    assert.equal(r.ok, false);
    assert.match(r.reason, /no written authorization from Kalshi is recorded/);
  });
  void it("off without the owner's switch, whatever the record says", () => {
    for (const v of [undefined, "0"]) {
      const r = kalshiPermit({ KALSHI_RECORDING: v }, GRANTED);
      assert.equal(r.ok, false);
      assert.match(r.reason, /KALSHI_RECORDING is not 1/);
    }
  });
  void it("a record without a date, a document or both scopes opens nothing", () => {
    const on = { KALSHI_RECORDING: "1" };
    const cases: [Partial<KalshiAuthorization>, RegExp][] = [
      [{ grantedOn: null }, /no grant date/],
      [{ grantedOn: "5 Jan 2027" }, /no grant date/],
      [{ reference: " " }, /names no document/],
      [{ covers: ["storage"] }, /does not cover internal_benchmarking/],
      [{ covers: ["display"] }, /does not cover storage and internal_benchmarking/],
    ];
    for (const [change, why] of cases) {
      const r = kalshiPermit(on, { ...GRANTED, ...change });
      assert.equal(r.ok, false);
      assert.match(r.reason, why);
    }
  });
  void it("both keys: a permit naming the grant", () => {
    const r = kalshiPermit({ KALSHI_RECORDING: "1" }, GRANTED);
    assert.equal(r.ok, true);
    assert.deepEqual(
      [r.permit.grantedOn, r.permit.reference],
      ["2027-01-05", "Kalshi letter 2027-01-05"],
    );
  });
});
