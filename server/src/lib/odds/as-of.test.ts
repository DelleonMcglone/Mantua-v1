import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { closingConsensus, consensusAsOf, openingConsensus, preKickoff } from "./as-of.ts";

const H = 3_600_000;
const K = Date.parse("2025-09-07T17:00:00Z");
const row = (hoursBefore: number, tag: string) => ({
  asOfMs: K - hoursBefore * H,
  kickoffMs: K,
  tag,
});
// Deliberately unsorted, with in-play rows (at and after kickoff) mixed in.
const rows = [
  row(1, "t1"),
  row(-2, "inplay2"),
  row(24, "t24"),
  row(0, "atKickoff"),
  row(168, "open"),
  row(6, "t6"),
];

void describe("consensusAsOf (Task 001, look-ahead protection)", () => {
  void it("returns the latest row at or before as_of, never a later one", () => {
    assert.equal(consensusAsOf(rows, K - 7 * H)?.tag, "t24");
    assert.equal(consensusAsOf(rows, K - 6 * H)?.tag, "t6"); // equal timestamp is available
    assert.equal(consensusAsOf(rows, K - 30 * H)?.tag, "open");
  });
  void it("nothing is available before the first snapshot", () => {
    assert.equal(consensusAsOf(rows, K - 200 * H), null);
  });
  void it("in-play rows never leak, even when as_of is after kickoff", () => {
    assert.equal(consensusAsOf(rows, K)?.tag, "t1");
    assert.equal(consensusAsOf(rows, K + 10 * H)?.tag, "t1");
    assert.equal(consensusAsOf([row(0, "atKickoff"), row(-1, "inplay")], K + H), null);
  });
  void it("future rows never leak: every result's as_of ≤ the query time", () => {
    for (let h = -5; h <= 200; h += 0.5) {
      const r = consensusAsOf(rows, K - h * H);
      if (r) {
        assert.ok(r.asOfMs <= K - h * H);
        assert.ok(r.asOfMs < K);
      }
    }
  });
});

void describe("closing, opening and the pre-kickoff set", () => {
  void it("closing is the last pre-kickoff row; opening the first", () => {
    assert.equal(closingConsensus(rows)?.tag, "t1");
    assert.equal(openingConsensus(rows)?.tag, "open");
  });
  void it("preKickoff keeps only rows strictly before kickoff, sorted ascending", () => {
    assert.deepEqual(
      preKickoff(rows).map((r) => r.tag),
      ["open", "t24", "t6", "t1"],
    );
    assert.equal(closingConsensus([row(0, "atKickoff")]), null);
  });
});
