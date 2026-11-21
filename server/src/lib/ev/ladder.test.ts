import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeBook } from "../venue-data/book.ts";
import { level } from "../venue-data/units.ts";
import { evLadder } from "./ladder.ts";

const L = (p: string, s: string) => {
  const x = level(p, s);
  if (!x) throw new Error("bad");
  return x;
};
const BOOK = makeBook([L("0.40", "5")], [L("0.42", "3"), L("0.45", "7")]);
const PAY = { payoutProbability: 0.5997, pVoid: 0, voidRefund: null };

void describe("evLadder (Task 014 size dependence, hand-computed book)", () => {
  const rows = evLadder(BOOK, PAY, [1, 5, 10, 100], 0.5997);
  void it("EV per contract falls as the fill walks the book", () => {
    assert.deepEqual(
      rows.slice(0, 3).map((r) => [r.requested, r.averagePrice, r.ev?.perContract]),
      [
        [1, 0.42, 0.1797],
        [5, 0.432, 0.1677],
        [10, 0.441, 0.1587],
      ],
    );
  });
  void it("not enough depth: EV on what fills, the unfilled size reported", () => {
    const r = rows[3];
    assert.deepEqual([r.filled, r.unfilled, r.complete, r.ev?.total], [10, 90, false, 1.587]);
  });
  void it("the most available within the price limit is its own row", () => {
    assert.deepEqual([rows[4]?.requested, rows[4]?.label], [10, "max within 0.5997"]);
    assert.equal(evLadder(BOOK, PAY, [], 0.43)[0]?.requested, 3);
  });
  void it("an empty ask side: nothing fills, no EV, never a made-up price", () => {
    const r = evLadder(makeBook([L("0.40", "5")], []), PAY, [1], 0.5997);
    assert.deepEqual([r[0]?.filled, r[0]?.averagePrice, r[0]?.ev], [0, null, null]);
    assert.equal(r[1]?.requested, 0);
  });
});
