import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertOutOfSample, declareSplit, walkForwardSplits } from "./oos.ts";

void describe("declareSplit (Task 002)", () => {
  void it("train and test must be declared, non-empty and disjoint", () => {
    const s = declareSplit([2020, 2021], [2022]);
    assert.deepEqual(s, { trainSeasons: [2020, 2021], testSeasons: [2022] });
    assert.throws(() => declareSplit([2020], [2020, 2021]), /overlap/);
    assert.throws(() => declareSplit([2020], []), /test/);
  });
  void it("assertOutOfSample refuses a training season and allows a test one", () => {
    const s = declareSplit([2024], [2025]);
    assert.throws(() => {
      assertOutOfSample(s, 2024);
    }, /in-sample/);
    assert.doesNotThrow(() => {
      assertOutOfSample(s, 2025);
    });
    assert.throws(() => {
      assertOutOfSample(s, 2023);
    }, /not declared/);
  });
  void it("walk-forward: fit through N, test on N+1, growing", () => {
    assert.deepEqual(walkForwardSplits([2020, 2021, 2022, 2023]), [
      { trainSeasons: [2020], testSeasons: [2021] },
      { trainSeasons: [2020, 2021], testSeasons: [2022] },
      { trainSeasons: [2020, 2021, 2022], testSeasons: [2023] },
    ]);
    assert.deepEqual(walkForwardSplits([2020, 2021, 2022, 2023], 2), [
      { trainSeasons: [2020, 2021], testSeasons: [2022] },
      { trainSeasons: [2020, 2021, 2022], testSeasons: [2023] },
    ]);
  });
});
