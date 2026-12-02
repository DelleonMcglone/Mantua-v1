import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./evaluate.ts";
import { AS_OF, inputs, samplesBetween } from "./evaluate-fake.ts";
import { sortSlate } from "./slate.ts";

const at = (pHome: number) =>
  evaluate(
    inputs({
      probability: {
        source: "signal",
        signal: "s",
        version: "1",
        pHome,
        samples: samplesBetween(pHome - 0.15, pHome + 0.3),
        evidence: true,
        asOf: AS_OF - 1,
      },
    }),
  );

void describe("sortSlate (Task 014): by the interval's low bound, never central EV", () => {
  void it("a higher central EV with a lower low bound ranks lower; not evaluable goes last", () => {
    const wide = at(0.7); // central higher, low 0.55
    const narrow = evaluate(
      inputs({
        probability: {
          source: "signal",
          signal: "s",
          version: "1",
          pHome: 0.66,
          samples: samplesBetween(0.64, 0.68),
          evidence: true,
          asOf: AS_OF - 1,
        },
      }),
    );
    const none = evaluate(inputs({ spec: null }));
    const order = sortSlate([none, wide, narrow]);
    assert.ok(wide.evaluable && narrow.evaluable);
    assert.ok(wide.ev.interval.central > narrow.ev.interval.central);
    assert.deepEqual(
      order.map((r) => (r.evaluable ? r.probability.pHome : "none")),
      [0.66, 0.7, "none"],
    );
  });
});
