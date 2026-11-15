import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  americanToImplied,
  decimalToImplied,
  deVig,
  overround,
  twoWayNoVig,
  DE_VIG_METHODS,
} from "./convert.ts";

const close = (a: number, b: number, eps = 1e-6) => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};

void describe("americanToImplied (Task 001)", () => {
  void it("favourite and underdog", () => {
    close(americanToImplied(-150) ?? NaN, 0.6);
    close(americanToImplied(130) ?? NaN, 100 / 230);
    close(americanToImplied(-110) ?? NaN, 110 / 210);
  });
  void it("rejects prices that are not American odds", () => {
    assert.equal(americanToImplied(0), null);
    assert.equal(americanToImplied(50), null);
    assert.equal(americanToImplied(-99), null);
    assert.equal(americanToImplied(Number.NaN), null);
    assert.equal(americanToImplied(1.5), null);
  });
});

void describe("decimalToImplied", () => {
  void it("1.91 → 0.5236", () => {
    close(decimalToImplied(1.91) ?? NaN, 1 / 1.91);
  });
  void it("rejects ≤ 1 and non-finite", () => {
    assert.equal(decimalToImplied(1), null);
    assert.equal(decimalToImplied(0.5), null);
    assert.equal(decimalToImplied(Number.POSITIVE_INFINITY), null);
  });
});

void describe("deVig", () => {
  const implied = [0.6, 100 / 230]; // -150 / +130, overround 3.48%
  void it("lists both methods", () => {
    assert.deepEqual([...DE_VIG_METHODS], ["proportional", "additive"]);
  });
  void it("proportional normalises to one", () => {
    const p = deVig(implied, "proportional");
    assert.ok(p);
    close(p[0] + p[1], 1);
    close(p[0], 0.6 / (0.6 + 100 / 230));
  });
  void it("additive subtracts the overround equally", () => {
    const p = deVig(implied, "additive");
    assert.ok(p);
    close(p[0] + p[1], 1);
    close(p[0], 0.6 - overround(implied) / 2);
  });
  void it("pick'em −110/−110 is 0.5 both ways under both methods", () => {
    const pe = [110 / 210, 110 / 210];
    for (const m of DE_VIG_METHODS) {
      const p = deVig(pe, m);
      assert.ok(p);
      close(p[0], 0.5);
      close(p[1], 0.5);
    }
  });
  void it("refuses when a side is invalid or the result would leave (0, 1)", () => {
    assert.equal(deVig([0.6, 0], "proportional"), null);
    assert.equal(deVig([0.6, Number.NaN], "proportional"), null);
    assert.equal(deVig([0.9, 0.9, 0.05], "additive"), null); // additive would push a side below zero
    assert.equal(deVig([0.6], "proportional"), null);
  });
});

void describe("twoWayNoVig", () => {
  void it("returns home, away, implied sides and overround from raw prices", () => {
    const r = twoWayNoVig(-150, 130, "proportional");
    assert.ok(r);
    close(r.homeImplied, 0.6);
    close(r.awayImplied, 100 / 230);
    close(r.overround, 0.6 + 100 / 230 - 1);
    close(r.home + r.away, 1);
    assert.equal(r.method, "proportional");
  });
  void it("is null when either price is unusable", () => {
    assert.equal(twoWayNoVig(-150, 0, "proportional"), null);
    assert.equal(twoWayNoVig(20, 130, "additive"), null);
  });
});
