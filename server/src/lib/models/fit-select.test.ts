import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  selectAndFit,
  trainSeasonsFor,
  walkForward,
  type Candidate,
  type ModelRow,
} from "./fit-select.ts";

const rows = (signal: number): ModelRow[] => {
  const out: ModelRow[] = [];
  for (const season of [2016, 2017, 2018, 2019, 2020])
    for (let i = 0; i < 300; i += 1) {
      const x = ((i % 21) - 10) / 10;
      const p = 1 / (1 + Math.exp(-signal * x));
      out.push({
        gameId: `${String(season)}-${String(i)}`,
        season,
        y: (i * 7919 + season) % 100 < p * 100 ? 1 : 0,
        x: { const: 1, s: x },
      });
    }
  return out;
};

void describe("fit-select (Task 005, time-aware)", () => {
  void it("training seasons are every season before the test season, never after", () => {
    assert.deepEqual(trainSeasonsFor(2020, 2016), [2016, 2017, 2018, 2019]);
    assert.throws(() => trainSeasonsFor(2016, 2016), /no training season/);
  });
  void it("chooses the configuration that carries signal on the training seasons", () => {
    const good: Candidate = {
      key: "good",
      rows: rows(2),
      columns: ["const", "s"],
      free: ["const"],
    };
    const noise: Candidate = {
      key: "noise",
      rows: rows(2).map((r) => ({ ...r, x: { const: 1, s: ((r.gameId.length * 31) % 7) / 7 } })),
      columns: ["const", "s"],
      free: ["const"],
    };
    const f = selectAndFit([noise, good], [2016, 2017, 2018, 2019]);
    assert.ok(f);
    assert.equal(f.key, "good");
    assert.ok(f.beta[1] > 1);
  });
  void it("walk-forward predicts only the test seasons, each from earlier seasons", () => {
    const c: Candidate = { key: "c", rows: rows(1.5), columns: ["const", "s"], free: ["const"] };
    const wf = walkForward([c], [2019, 2020], 2016);
    assert.deepEqual(
      wf.folds.map((f) => [f.test, f.train]),
      [
        [2019, [2016, 2017, 2018]],
        [2020, [2016, 2017, 2018, 2019]],
      ],
    );
    assert.equal(wf.predictions.size, 600);
    assert.ok(
      [...wf.predictions.keys()].every((k) => k.startsWith("2019") || k.startsWith("2020")),
    );
    for (const p of wf.predictions.values()) assert.ok(p > 0 && p < 1);
  });
  void it("changing a test-season outcome cannot change that season's predictions", () => {
    const base = rows(1.5);
    const flipped = base.map((r) =>
      r.season === 2020 ? { ...r, y: (1 - (r.y ?? 0)) as 0 | 1 } : r,
    );
    const a = walkForward(
      [{ key: "c", rows: base, columns: ["const", "s"], free: ["const"] }],
      [2020],
      2016,
    ).predictions;
    const b = walkForward(
      [{ key: "c", rows: flipped, columns: ["const", "s"], free: ["const"] }],
      [2020],
      2016,
    ).predictions;
    assert.deepEqual([...a.entries()], [...b.entries()]);
  });
});
