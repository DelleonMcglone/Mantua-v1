import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { between, firstAfter, firstAtOrAfter, lastAtOrBefore } from "./by-time.ts";

const xs = [1, 3, 3, 3, 7, 9, 9].map((t, i) => ({ t, i }));

void describe("binary searches over ascending times", () => {
  void it("each matches the filter it replaces, at every probe time, ties included", () => {
    for (const series of [xs, [], [{ t: 5, i: 0 }]])
      for (let t = -1; t <= 11; t += 0.5) {
        assert.equal(
          firstAtOrAfter(series, t),
          series.findIndex((x) => x.t >= t) === -1
            ? series.length
            : series.findIndex((x) => x.t >= t),
        );
        assert.equal(
          firstAfter(series, t),
          series.findIndex((x) => x.t > t) === -1
            ? series.length
            : series.findIndex((x) => x.t > t),
        );
        assert.deepEqual(lastAtOrBefore(series, t), series.filter((x) => x.t <= t).at(-1));
        for (let u = -1; u <= 11; u += 1)
          assert.deepEqual(
            between(series, t, u),
            series.filter((x) => x.t > t && x.t <= u),
          );
      }
  });
  void it("the last of equal times wins, as filter(...).at(-1) did", () => {
    assert.equal(lastAtOrBefore(xs, 3)?.i, 3);
    assert.equal(lastAtOrBefore(xs, 0), undefined);
  });
});
