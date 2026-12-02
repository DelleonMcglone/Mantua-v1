import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import { accuracyReport, accuracyRows } from "./accuracy.ts";
import { estimateCosts } from "./estimate.ts";
import { input } from "./estimate-fake.ts";
import { compareFill, fillBias } from "./fills.ts";

const lv = (rows: [string, string][]) =>
  rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);
const book = (bid: string, asks: [string, string][]) => makeBook(lv([[bid, "50"]]), lv(asks));
const H = 300_000;

void describe("cost accuracy on stored books (Task 016)", () => {
  void it("a book that did not move: no error; one whose ask rose a cent: a 0.01 delay error", () => {
    const still = [
      { t: 0, book: book("0.40", [["0.42", "20"]]) },
      { t: H, book: book("0.40", [["0.42", "20"]]) },
    ];
    const moved = [
      { t: 0, book: book("0.40", [["0.42", "20"]]) },
      { t: H, book: book("0.41", [["0.43", "20"]]) },
    ];
    const rows = accuracyRows(
      "polymarket",
      [still, moved],
      H,
      () => ({ expected: 0, sd: 0.005 }),
      [10],
    );
    assert.deepEqual(
      rows.map((r) => [r.error, r.delayError, r.impactError, r.insideDelayRange]),
      [
        [0, 0, 0, true],
        [0.01, 0.01, 0, false],
      ],
    );
  });
  void it("a thinner later book: the same order walks further, an impact error", () => {
    const s = [
      { t: 0, book: book("0.40", [["0.42", "20"]]) },
      {
        t: H,
        book: book("0.40", [
          ["0.42", "5"],
          ["0.46", "20"],
        ]),
      },
    ];
    const r = accuracyRows("polymarket", [s], H, () => null, [10]).at(0);
    assert.deepEqual([r?.delayError, r?.impactError, r?.error], [0, 0.02, 0.02]);
  });
  void it("orders that do not fill completely at both times, and books with no later book in reach, are left out", () => {
    const s = [
      { t: 0, book: book("0.40", [["0.42", "20"]]) },
      { t: 5 * H, book: book("0.40", [["0.42", "20"]]) },
    ];
    assert.deepEqual(
      accuracyRows("polymarket", [s], H, () => null, [10]),
      [],
    );
    const short = [
      { t: 0, book: book("0.40", [["0.42", "5"]]) },
      { t: H, book: book("0.40", [["0.42", "5"]]) },
    ];
    assert.deepEqual(
      accuracyRows("polymarket", [short], H, () => null, [10]),
      [],
    );
  });
  void it("the report: bias and mean absolute error by venue, liquidity level and size; empty says so", () => {
    const moved = [
      { t: 0, book: book("0.40", [["0.42", "20"]]) },
      { t: H, book: book("0.41", [["0.43", "20"]]) },
    ];
    const rep = accuracyReport(
      accuracyRows("polymarket", [moved], H, () => ({ expected: 0.004, sd: 0.01 }), [10]),
    );
    assert.deepEqual(rep.groups, [
      {
        venue: "polymarket",
        liquidity: "medium",
        size: 10,
        n: 1,
        bias: 0.006,
        meanAbsError: 0.006,
        delayBias: 0.006,
        impactBias: 0,
        insideDelayRange: 1,
      },
    ]);
    assert.equal(accuracyReport([]).note, "no pair of stored books a fill horizon apart yet");
  });
});

void describe("real-fill comparison (ready for paper trading and execution)", () => {
  const predicted = estimateCosts(input());
  const fill = (averagePrice: number) => ({
    contracts: 10,
    averagePrice,
    feesUsd: 0.12317,
    otherUsd: 0,
    decisionMid: 0.41,
  });
  void it("predicted vs actual per component: a fill one cent worse is a 0.01 excess in price, none in fees", () => {
    assert.ok(predicted.available);
    const c = compareFill(predicted, fill(0.453));
    // predicted price over mid: spread 0.01 + impact 0.021 + delay 0.002 = 0.033; actual 0.453 − 0.41 = 0.043
    assert.deepEqual(
      c.rows.map((r) => [r.predicted, r.actual, r.excess]),
      [
        [0.033, 0.043, 0.01],
        [0.01232, 0.01232, 0],
        [0, 0, 0],
      ],
    );
    assert.equal(c.total.excess, 0.01);
  });
  void it("alerts only when the mean excess passes half a cent over at least 30 fills", () => {
    assert.ok(predicted.available);
    const worse = compareFill(predicted, fill(0.453));
    assert.deepEqual(fillBias(Array.from({ length: 29 }, () => worse)).alerts, []);
    assert.equal(
      fillBias(Array.from({ length: 30 }, () => worse)).alerts[0]?.id,
      "execution-costs-above-estimate",
    );
    assert.deepEqual(
      fillBias(Array.from({ length: 30 }, () => compareFill(predicted, fill(0.443)))).alerts,
      [],
    );
    assert.deepEqual(fillBias([]), { n: 0, meanExcessPerContract: null, alerts: [] });
  });
});
