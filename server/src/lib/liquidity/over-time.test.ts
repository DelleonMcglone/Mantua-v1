import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeBook } from "../venue-data/book.ts";
import type { BookLevel } from "../venue-data/model.ts";
import { level } from "../venue-data/units.ts";
import {
  aroundEvents,
  bestWindow,
  gameType,
  newsTimes,
  overTime,
  timeBucket,
} from "./over-time.ts";
import { slippageValidation } from "./slippage.ts";

const H = 3_600_000;
const K = Date.parse("2026-11-29T18:00:00Z"); // a Sunday, 1 pm Eastern
const obs = (hoursBefore: number, spread: number, depth2c: number, over = {}) => ({
  venue: "polymarket",
  contractId: "c",
  t: K - hoursBefore * H,
  kickoff: K,
  spread,
  depth2c,
  consensus: 0.62,
  ...over,
});

void describe("liquidity over time (Task 017)", () => {
  void it("time buckets and game types", () => {
    assert.deepEqual(
      [100, 48, 12, 3, 0.5, -1].map((h) => timeBucket(h * H)),
      ["3+ days", "1–3 days", "6–24 h", "1–6 h", "final hour", "in play"],
    );
    assert.equal(gameType(K, 0.62), "daytime, favourite");
    assert.equal(gameType(Date.parse("2026-11-30T01:20:00Z"), 0.52), "prime time, pick'em");
    assert.equal(gameType(K, null), "daytime, odds unknown");
  });
  void it("median spread and depth by bucket; liquidity is best where depth near the mid is greatest", () => {
    const rows = overTime([
      obs(100, 0.04, 200),
      obs(90, 0.04, 300),
      obs(12, 0.02, 900),
      obs(0.5, 0.01, 2500),
      obs(0.4, 0.01, 3500),
      obs(-1, 0.03, 100),
    ]);
    assert.deepEqual(
      rows.map((r) => [r.bucket, r.n, r.medianSpread, r.medianDepth2c]),
      [
        ["3+ days", 2, 0.04, 250],
        ["6–24 h", 1, 0.02, 900],
        ["final hour", 2, 0.01, 3000],
        ["in play", 1, 0.03, 100],
      ],
    );
    assert.equal(bestWindow(rows), "final hour");
    assert.equal(bestWindow([]), null);
  });
  void it("a book that empties right before kickoff: the final hour is not the best window", () => {
    const rows = overTime([obs(12, 0.02, 900), obs(0.5, 0.08, 20)]);
    assert.equal(bestWindow(rows), "6–24 h");
  });
  void it("news times: inactives 90 minutes out, and the Friday before a Sunday game", () => {
    const n = newsTimes(K);
    assert.deepEqual(
      n.map((x) => new Date(x.t).toISOString()),
      ["2026-11-29T16:30:00.000Z", "2026-11-27T21:00:00.000Z"],
    );
  });
  void it("around an event: the hour before against the hour after (sudden depth after news)", () => {
    const e = [{ kind: "inactives", t: K - 1.5 * H }];
    const r = aroundEvents([obs(2, 0.03, 400), obs(1.2, 0.01, 2000), obs(1, 0.01, 2400)], e);
    assert.deepEqual(
      [r[0]?.before.medianDepth2c, r[0]?.after.medianDepth2c, r[0]?.after.medianSpread],
      [400, 2200, 0.01],
    );
  });
});

void describe("slippage validation (Task 016's comparison, split by time before kickoff)", () => {
  const lv = (rows: [string, string][]) =>
    rows.map(([p, s]) => level(p, s)).filter((l): l is BookLevel => l !== null);
  const book = (ask: string) => makeBook(lv([["0.40", "5000"]]), lv([[ask, "5000"]]));
  const FILL = 300_000;
  void it("a venue whose asks rise a cent between decision and fill, 30 times: logged as a fix for 016", () => {
    const rising = Array.from({ length: 31 }, (_, k) => [
      { t: K - 3 * H + k * 1000, book: book("0.42") },
      { t: K - 3 * H + k * 1000 + FILL, book: book("0.43") },
    ]);
    const v = slippageValidation(
      "polymarket",
      rising.map((b) => ({ kickoff: K, books: b })),
      FILL,
      () => ({ expected: 0, sd: 0.002 }),
    );
    assert.deepEqual(
      [v.byTime.map((b) => b.timeToKickoff), v.byTime[0]?.groups[0]?.bias],
      [["1–6 h"], 0.01],
    );
    assert.equal(v.fixesFor016.length, 3);
    assert.match(
      v.fixesFor016[0] ?? "",
      /^polymarket, medium books, 10 contracts, 1–6 h: costs underestimated by 0\.01 per contract over 31 orders$/,
    );
  });
  void it("accurate estimates log no fix; no stored books says so", () => {
    const flat = Array.from({ length: 31 }, (_, k) => [
      { t: K - 3 * H + k * 1000, book: book("0.42") },
      { t: K - 3 * H + k * 1000 + FILL, book: book("0.42") },
    ]);
    assert.deepEqual(
      slippageValidation(
        "polymarket",
        flat.map((b) => ({ kickoff: K, books: b })),
        FILL,
        () => null,
      ).fixesFor016,
      [],
    );
    assert.equal(
      slippageValidation("polymarket", [], FILL, () => null).note,
      "no pair of stored books a fill horizon apart yet",
    );
  });
});
