import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { liquidityLabel, type Reliability } from "./label.ts";
import { bookProfile, combineProfiles } from "./profile.ts";

const lv = (rows: [string, string][]) =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);
const book = (bids: [string, string][], asks: [string, string][]) => makeBook(lv(bids), lv(asks));
// mid 0.50: asks at +1¢, +2¢, +5¢, +8¢; bids at −1¢, −3¢
const B = book(
  [
    ["0.49", "400"],
    ["0.47", "100"],
  ],
  [
    ["0.51", "300"],
    ["0.52", "700"],
    ["0.55", "1000"],
    ["0.58", "2000"],
  ],
);
const fresh: { stale: boolean; reasons: string[] } = { stale: false, reasons: [] };
const reliable: Reliability = { fragileShare: 0.1, refillShare: 0.8 };

void describe("book profile (Task 017, hand-computed)", () => {
  void it("depth within 1¢, 2¢ and 5¢ of the mid, in contracts and dollars, on each side", () => {
    const p = bookProfile(B);
    assert.deepEqual([p.mid, p.spread, p.crossed], [0.5, 0.02, false]);
    assert.deepEqual(p.ask.bands, [
      { band: 0.01, contracts: 300, usd: 153 },
      { band: 0.02, contracts: 1000, usd: 517 },
      { band: 0.05, contracts: 2000, usd: 1067 },
    ]);
    assert.deepEqual(
      p.bid.bands.map((b) => b.contracts),
      [400, 400, 500],
    );
  });
  void it("concentration: the largest level's share of the side (2,000 of 4,000 asks; 400 of 500 bids)", () => {
    const p = bookProfile(B);
    assert.deepEqual([p.ask.concentration, p.bid.concentration], [0.5, 0.8]);
    assert.equal(bookProfile(book([], [])).ask.concentration, null);
  });
  void it("combined across venues: total depth per band and each venue's share", () => {
    const other = bookProfile(book([["0.49", "100"]], [["0.51", "100"]]));
    const c = combineProfiles([
      { venue: "a", profile: bookProfile(B) },
      { venue: "b", profile: other },
    ]);
    const ask1 = c.find((s) => s.side === "ask")?.bands[0];
    assert.deepEqual(ask1, {
      band: 0.01,
      totalContracts: 400,
      shares: [
        { venue: "a", share: 0.75 },
        { venue: "b", share: 0.25 },
      ],
    });
  });
});

void describe("liquidity label thresholds", () => {
  const label = (b: ReturnType<typeof book>, rel = reliable, stale = fresh, min = 5) =>
    liquidityLabel(bookProfile(b), stale, min, rel);
  void it("deep: spread ≤ 2¢, ≥ 1,000 within 2¢, not concentrated, reliable", () => {
    assert.equal(label(B).label, "deep");
  });
  void it("adequate: 100 within 2¢ and spread ≤ 4¢; or deep numbers with unmeasured or fragile depth", () => {
    assert.equal(label(book([["0.48", "50"]], [["0.52", "150"]])).label, "adequate");
    assert.deepEqual(label(B, { fragileShare: null, refillShare: null }), {
      label: "adequate",
      reasons: ["depth reliability not measured: at most adequate"],
    });
    assert.deepEqual(label(B, { fragileShare: 0.4, refillShare: 0.8 }).reasons, ["fragile depth"]);
    assert.deepEqual(label(B, { fragileShare: 0.1, refillShare: 0.3 }).reasons, [
      "slow refill after trades",
    ]);
  });
  void it("one very large level holding most of the depth cannot be deep", () => {
    const big = book(
      [["0.49", "400"]],
      [
        ["0.51", "5000"],
        ["0.52", "100"],
      ],
    );
    assert.deepEqual(label(big), {
      label: "adequate",
      reasons: ["depth concentrated in one level"],
    });
  });
  void it("thin: a wide spread or little depth near the mid", () => {
    assert.equal(label(book([["0.40", "500"]], [["0.50", "500"]])).label, "thin");
    assert.equal(label(book([["0.49", "50"]], [["0.51", "20"]])).label, "thin");
  });
  void it("not tradeable, each reason: stale, empty, one-sided, crossed, below the minimum order", () => {
    const why = (r: { label: string; reasons: string[] }) => [r.label, r.reasons[0]];
    assert.deepEqual(why(label(B, reliable, { stale: true, reasons: ["feed_not_confirmed"] })), [
      "not tradeable",
      "stale data: feed_not_confirmed",
    ]);
    assert.deepEqual(why(label(book([], []))), ["not tradeable", "empty book"]);
    assert.deepEqual(why(label(book([], [["0.51", "100"]]))), ["not tradeable", "one-sided book"]);
    assert.deepEqual(why(label(book([["0.55", "100"]], [["0.51", "100"]]))), [
      "not tradeable",
      "crossed book",
    ]);
    assert.deepEqual(why(label(book([["0.49", "100"]], [["0.51", "3"]]))), [
      "not tradeable",
      "ask depth 3 below the minimum order of 5",
    ]);
  });
  void it("prices near 1¢ and 99¢ are profiled like any other", () => {
    const p = bookProfile(book([["0.01", "1000"]], [["0.02", "1000"]]));
    assert.deepEqual([p.mid, p.ask.bands[0]?.contracts], [0.015, 1000]);
  });
});
