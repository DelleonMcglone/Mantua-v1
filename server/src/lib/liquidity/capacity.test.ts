import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { capacity, capacityCurve, largestWhere, usableDepth } from "./capacity.ts";
import { splitSimulation } from "./split.ts";

// A hand-computed ladder: asks 0.50 × 100, 0.52 × 100, 0.56 × 200; best 0.50.
const avg = (s: number) =>
  (Math.min(s, 100) * 0.5 +
    Math.min(Math.max(s - 100, 0), 100) * 0.52 +
    Math.max(s - 200, 0) * 0.56) /
  s;
// payout 0.53 central, 0.515 at the interval's low bound; a flat 0.006 of costs per contract
const evAt = (s: number) =>
  s > 400
    ? null
    : {
        size: s,
        net: 0.53 - avg(s) - 0.006,
        low: 0.515 - avg(s) - 0.006,
        high: 0.545 - avg(s) - 0.006,
      };
const impactAt = (s: number) => (s > 400 ? null : avg(s) - 0.5);

void describe("capacity (Task 017, hand-computed ladder)", () => {
  void it("central: net EV > 0 while the average fill is under 0.524 → 277 contracts", () => {
    // beyond 200: (102 + 0.56 (s − 200)) / s < 0.524 ⇔ 0.036 s < 10 ⇔ s < 277.8
    assert.equal(capacity(evAt, impactAt, 5, 400).ev.central, 277);
  });
  void it("conservative: at the low bound the average fill must stay under 0.509 → 181 contracts", () => {
    // between 100 and 200: (50 + 0.52 (s − 100)) / s < 0.509 ⇔ 0.011 s < 2 ⇔ s < 181.8
    const c = capacity(evAt, impactAt, 5, 400);
    assert.equal(c.ev.conservative, 181);
    assert.ok(c.ev.conservative < c.ev.central);
    assert.equal(c.netEvAtConservative?.size, 181);
  });
  void it("impact capacity: average fill within 2¢ of the best price → 250 contracts, whatever the EV", () => {
    // (102 + 0.56 (s − 200)) / s ≤ 0.52 ⇔ 0.04 s ≤ 10 ⇔ s ≤ 250
    assert.deepEqual(capacity(evAt, impactAt, 5, 400).impact, { limit: 0.02, size: 250 });
  });
  void it("usable depth caps every capacity; fragile and unmeasured depth is discounted", () => {
    assert.equal(usableDepth(400, 0.25), 300);
    assert.equal(usableDepth(400, null), 200);
    assert.equal(usableDepth(400, 0), 400);
    const c = capacity(evAt, impactAt, 5, usableDepth(400, null));
    assert.deepEqual([c.ev.central, c.ev.conservative, c.impact.size], [200, 181, 200]);
  });
  void it("no positive EV even at the minimum order: capacity 0", () => {
    const never = (s: number) => ({ size: s, net: -0.01, low: -0.02, high: 0 });
    const c = capacity(never, impactAt, 5, 400);
    assert.deepEqual([c.ev.central, c.ev.conservative, c.netEvAtConservative], [0, 0, null]);
    assert.equal(
      largestWhere(5, 4, () => true),
      0,
    );
  });
  void it("the curve runs from the minimum order to usable depth and shows the turn negative", () => {
    const curve = capacityCurve(evAt, 5, 400);
    assert.deepEqual([curve.at(0)?.size, curve.at(-1)?.size], [5, 400]);
    assert.ok((curve.at(0)?.net ?? 0) > 0 && (curve.at(-1)?.net ?? 0) < 0);
    assert.deepEqual(capacityCurve(evAt, 5, 3), []);
  });
});

void describe("cross-venue split (simulation only)", () => {
  const venue = (name: string, best: number, slope: number, minOrder = 5, cap = 100) => ({
    venue: name,
    minOrder,
    capacity: cap,
    allInAt: (s: number) => best + slope * s,
  });
  void it("two venues with rising prices: splitting beats either alone", () => {
    const r = splitSimulation([venue("a", 0.5, 0.0002), venue("b", 0.505, 0.0001)], 200);
    // alone: a 0.54, b 0.525. Cost x (0.5 + 0.0002 x) + y (0.505 + 0.0001 y) is least at x = 75;
    // on the 10-contract grid x = 70: (70 × 0.514 + 130 × 0.518) / 200 = 0.5166
    assert.deepEqual(r.best, {
      legs: [
        { venue: "a", size: 70 },
        { venue: "b", size: 130 },
      ],
      allIn: 0.5166,
    });
    assert.equal(r.improvementPerContract, 0.0084);
    assert.equal(r.combinedCapacity, 200);
    assert.equal(r.note, "simulation only: no order is placed");
  });
  void it("different minimum orders: a leg under a venue's minimum is not used", () => {
    const r = splitSimulation([venue("a", 0.5, 0.0002), venue("b", 0.505, 0.0001, 180)], 200);
    assert.deepEqual(r.best?.legs, [
      { venue: "a", size: 20 },
      { venue: "b", size: 180 },
    ]);
  });
  void it("a game with contracts on only one venue: nothing to split", () => {
    const r = splitSimulation([venue("a", 0.5, 0.0002)], 200);
    assert.deepEqual(
      [r.best?.legs, r.note],
      [[{ venue: "a", size: 200 }], "one venue: nothing to split across"],
    );
  });
});
