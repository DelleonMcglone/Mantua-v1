import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BACKTEST_CONFIG, biasReport } from "./bias.ts";
import { renderBias } from "./bias-render.ts";

void describe("renderBias (Task 014)", () => {
  void it("states the basis, the config, and that an empty backtest is not evidence", () => {
    const md = renderBias(biasReport([], BACKTEST_CONFIG), "2026-11-21T23:00:00.000Z");
    assert.match(
      md,
      /\*\*Basis:\*\* before fees and execution costs\. Seed 20261121, 2000 resamples, 10 contracts per entry/,
    );
    assert.match(md, /not evidence either way/);
    assert.match(md, /\| All \| 0 \| — \| — \| — \| — \|/);
  });
});
