import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { executableView, type ExecutableInputs } from "./executable-view.ts";

const AS_OF = 1_795_000_600_000;
const STALE = 120_000;
const base: ExecutableInputs = {
  contractId: "c1",
  venue: "polymarket",
  book: {
    venueTs: AS_OF - 60_000,
    receivedAt: AS_OF - 59_000,
    hash: "h",
    source: "rest",
    bids: [
      ["0.40", "5"],
      ["0.38", "10"],
    ],
    asks: [
      ["0.42", "3"],
      ["0.45", "7"],
    ],
  },
  top: { receivedAt: AS_OF - 59_000, bestBid: 0.4, bestAsk: 0.42 },
  heartbeat: { at: AS_OF - 5_000, staleContractIds: [] },
};

void describe("executableView (Task 012 get_executable_price)", () => {
  void it("walks the stored book at as_of: buy 15 against 10 offered is a partial fill", () => {
    const v = executableView(base, "buy", 15, AS_OF, STALE);
    assert.equal(v.stale, false);
    assert.ok(v.result);
    assert.equal(v.result.filledContracts, 10);
    assert.equal(v.result.unfilledContracts, 5);
    assert.equal(v.result.averagePrice, 0.441);
    assert.equal(v.result.worstPrice, 0.45);
    assert.equal(v.result.impactVsMid, 0.031);
    assert.deepEqual(v.feesApplied, false);
    assert.equal(v.bookReceivedAt, AS_OF - 59_000);
  });
  void it("a top change after the stored book that differs from it is flagged", () => {
    const v = executableView(
      { ...base, top: { receivedAt: AS_OF - 1_000, bestBid: 0.41, bestAsk: 0.42 } },
      "buy",
      1,
      AS_OF,
      STALE,
    );
    assert.deepEqual(v.flags, ["book_older_than_top"]);
  });
  void it("stale feed: no current result; the last known walk is kept, labelled", () => {
    const v = executableView({ ...base, heartbeat: null }, "sell", 5, AS_OF, STALE);
    assert.equal(v.stale, true);
    assert.equal(v.result, null);
    assert.equal(v.lastKnown?.averagePrice, 0.4);
  });
  void it("no stored book at or before as_of: nothing to walk", () => {
    const v = executableView({ ...base, book: null }, "buy", 1, AS_OF, STALE);
    assert.deepEqual(v.staleReasons, ["no_book"]);
    assert.equal(v.lastKnown, null);
  });
});
