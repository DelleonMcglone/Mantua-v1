import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { measure } from "./measure.ts";
import { consensusEstimation, priceSource, stalenessSource } from "./sources-named.ts";
import { excluded } from "./sources.ts";

const books = [0.55, 0.58, 0.6, 0.61, 0.64, 0.6, 0.59];
const ev = (d: { pHome: number; priceShift: number }) => d.pHome - (0.55 + d.priceShift);

void describe("measure (Task 015)", () => {
  void it("central, 50 ⊂ 80 ⊂ 95, every source listed with its note, the seed and draw count", () => {
    const u = measure(
      {
        pHome: 0.6,
        tie: 0,
        sources: [consensusEstimation(books, 0.6, 3), excluded("model", "one signal")],
        draws: 2000,
        seed: 3,
      },
      (d) => d.pHome,
    );
    assert.equal(u.central, 0.6);
    assert.ok(
      u.intervals["95"][0] <= u.intervals["80"][0] && u.intervals["80"][0] <= u.intervals["50"][0],
    );
    assert.ok(
      u.intervals["50"][1] <= u.intervals["80"][1] && u.intervals["80"][1] <= u.intervals["95"][1],
    );
    assert.deepEqual(
      u.sources.map((s) => [s.name, s.included]),
      [
        ["estimation", true],
        ["model", false],
      ],
    );
    assert.deepEqual([u.drawCount, u.seed], [2000, 3]);
  });
  void it("a thin book: price dominates, the driver says so, and a limit order narrows it most", () => {
    const u = measure(
      {
        pHome: 0.6,
        tie: 0,
        sources: [consensusEstimation(books, 0.6, 3), priceSource(0.06, 400, "a thin book")],
        draws: 3000,
        seed: 3,
      },
      ev,
    );
    assert.match(u.driver ?? "", /^price: a thin book/);
    assert.equal(u.narrowing[0]?.source, "price");
    const share = Object.fromEntries(u.attribution.map((a) => [a.name, a.share]));
    assert.ok((share["price"] ?? 0) > (share["estimation"] ?? 1));
  });
  void it("joint, not added: the joint width is below the sum of the one-source widths", () => {
    const one = (s: Parameters<typeof measure>[0]["sources"]) => {
      const u = measure({ pHome: 0.6, tie: 0, sources: s, draws: 3000, seed: 3 }, (d) => d.pHome);
      return u.intervals["80"][1] - u.intervals["80"][0];
    };
    const a = one([consensusEstimation(books, 0.6, 3)]);
    const b = one([stalenessSource(12)]);
    const ab = one([consensusEstimation(books, 0.6, 3), stalenessSource(12)]);
    assert.ok(ab < a + b && ab > Math.max(a, b));
  });
  void it("no width: no driver", () => {
    assert.equal(
      measure({ pHome: 0.6, tie: 0, sources: [], draws: 10, seed: 1 }, (d) => d.pHome).driver,
      null,
    );
  });
  void it("stable as the draw count increases: the 80% interval moves less than 0.005 from 4,000 to 16,000", () => {
    const at = (n: number) =>
      measure(
        {
          pHome: 0.6,
          tie: 0,
          sources: [consensusEstimation(books, 0.6, 3), stalenessSource(6)],
          draws: n,
          seed: 9,
        },
        (d) => d.pHome,
      ).intervals["80"];
    const [a, b] = [at(4000), at(16000)];
    assert.ok(Math.abs(a[0] - b[0]) < 0.005 && Math.abs(a[1] - b[1]) < 0.005);
  });
});
