import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateConsensus, AGGREGATE_METHODS, DEFAULT_BOOK_WEIGHTS } from "./consensus.ts";

const close = (a: number, b: number, eps = 1e-9) => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} ≠ ${String(b)}`);
};
const q = (book: string, homeProb: number) => ({ book, homeProb });

void describe("aggregateConsensus (Task 001)", () => {
  void it("lists the three methods, median first", () => {
    assert.deepEqual([...AGGREGATE_METHODS], ["median", "mean", "weighted"]);
  });
  void it("median of an odd count is the middle value", () => {
    const c = aggregateConsensus([q("a", 0.55), q("b", 0.6), q("c", 0.5)], "median");
    assert.ok(c);
    close(c.homeProb, 0.55);
    close(c.awayProb, 0.45);
    assert.equal(c.bookCount, 3);
    assert.deepEqual(c.books, ["a", "b", "c"]);
  });
  void it("median of an even count averages the middle two", () => {
    const c = aggregateConsensus([q("a", 0.5), q("b", 0.6), q("c", 0.52), q("d", 0.58)], "median");
    assert.ok(c);
    close(c.homeProb, 0.55);
  });
  void it("mean", () => {
    const c = aggregateConsensus([q("a", 0.5), q("b", 0.6)], "mean");
    assert.ok(c);
    close(c.homeProb, 0.55);
  });
  void it("weighted uses the weights given, default 1, Pinnacle 3 by default", () => {
    assert.equal(DEFAULT_BOOK_WEIGHTS["pinnacle"], 3);
    const c = aggregateConsensus([q("pinnacle", 0.6), q("draftkings", 0.5)], "weighted");
    assert.ok(c);
    close(c.homeProb, (0.6 * 3 + 0.5) / 4);
    const custom = aggregateConsensus([q("x", 0.6), q("y", 0.5)], "weighted", { x: 1, y: 3 });
    assert.ok(custom);
    close(custom.homeProb, (0.6 + 1.5) / 4);
  });
  void it("is null with no quotes and ignores quotes outside (0, 1)", () => {
    assert.equal(aggregateConsensus([], "median"), null);
    const c = aggregateConsensus([q("a", 0.5), q("bad", 1), q("worse", Number.NaN)], "median");
    assert.ok(c);
    assert.equal(c.bookCount, 1);
    assert.deepEqual(c.books, ["a"]);
  });
  void it("one book is still a consensus (the flag is raised elsewhere)", () => {
    const c = aggregateConsensus([q("a", 0.7)], "median");
    assert.ok(c);
    assert.equal(c.bookCount, 1);
  });
});
