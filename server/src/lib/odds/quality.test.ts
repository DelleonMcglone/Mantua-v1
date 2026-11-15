import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { gameFlags, snapshotFlags, QUALITY_THRESHOLDS } from "./quality.ts";

const H = 3_600_000;
const T = Date.parse("2025-09-07T17:00:00Z");
const quote = (over: Partial<Parameters<typeof snapshotFlags>[0][number]> = {}) => ({
  book: "draftkings",
  homeImplied: 0.55,
  awayImplied: 0.48,
  homeProb: 0.534,
  lastUpdateMs: T - H,
  ...over,
});

void describe("snapshotFlags (Task 001)", () => {
  void it("a healthy multi-book snapshot raises nothing", () => {
    assert.deepEqual(snapshotFlags([quote(), quote({ book: "fanduel", homeProb: 0.54 })], T), []);
  });
  void it("single book", () => {
    assert.deepEqual(snapshotFlags([quote()], T), ["single_book"]);
  });
  void it("probability outside (0, 1)", () => {
    const f = snapshotFlags([quote({ homeProb: 1 }), quote({ book: "b", homeProb: 0 })], T);
    assert.ok(f.includes("probability_out_of_range"));
  });
  void it("overround outside the plausible band", () => {
    const low = snapshotFlags(
      [quote({ homeImplied: 0.5, awayImplied: 0.49 }), quote({ book: "b" })],
      T,
    );
    assert.ok(low.includes("overround_implausible"));
    const high = snapshotFlags(
      [quote({ homeImplied: 0.7, awayImplied: 0.5 }), quote({ book: "b" })],
      T,
    );
    assert.ok(high.includes("overround_implausible"));
  });
  void it("stale book quote: last update older than the stale window", () => {
    const f = snapshotFlags(
      [quote({ lastUpdateMs: T - QUALITY_THRESHOLDS.staleQuoteMs - 1 }), quote({ book: "b" })],
      T,
    );
    assert.deepEqual(f, ["stale_quote"]);
    assert.deepEqual(snapshotFlags([quote({ lastUpdateMs: null }), quote({ book: "b" })], T), []);
  });
  void it("large gap between books", () => {
    const f = snapshotFlags([quote({ homeProb: 0.45 }), quote({ book: "b", homeProb: 0.6 })], T);
    assert.deepEqual(f, ["book_gap_large"]);
  });
});

void describe("gameFlags", () => {
  const row = (asOfMs: number) => ({ asOfMs, kickoffMs: T });
  void it("missing closing line when no pre-kickoff row exists", () => {
    assert.deepEqual(gameFlags([], T), ["missing_closing_line"]);
    assert.deepEqual(gameFlags([row(T), row(T + H)], T), ["missing_closing_line"]);
  });
  void it("closing line far from kickoff is flagged stale", () => {
    assert.deepEqual(gameFlags([row(T - 3 * 24 * H)], T), ["closing_line_stale"]);
    assert.deepEqual(gameFlags([row(T - 5 * 60_000)], T), []);
  });
});
