import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reliabilitySvg, sharpnessSvg, SERIES } from "./charts.ts";
import { buildArtifact, buildRunId } from "./run-artifact.ts";
import type { ModelEvaluation } from "./run.ts";
import { reliabilityTable } from "../calibration/reliability.ts";

const bins = reliabilityTable([
  { p: 0.3, y: 0 },
  { p: 0.7, y: 1 },
  { p: 0.75, y: 1 },
]);

void describe("charts (Task 002)", () => {
  void it("reliability: both series, legend, diagonal, no raw text injection", () => {
    const svg = reliabilitySvg(bins, bins, { model: "legacy <x>", market: "market" });
    assert.ok(svg.startsWith("<svg"));
    assert.ok(svg.includes(SERIES.model) && svg.includes(SERIES.market));
    assert.ok(svg.includes("stroke-dasharray"));
    assert.ok(svg.includes("legacy &lt;x>") && !svg.includes("legacy <x>"));
  });
  void it("sharpness: one bar per bin per series", () => {
    const svg = sharpnessSvg([1, 0, 0, 0, 0, 0, 0, 2, 0, 0], [0, 1, 0, 0, 0, 0, 0, 1, 1, 0], {
      model: "m",
      market: "k",
    });
    assert.equal((svg.match(/<rect /g) ?? []).length, 1 + 20);
  });
});

void describe("run artifact", () => {
  const ev = {
    model: { source: "m", version: "v1" },
    market: { source: "k", version: "k1" },
    config: {
      decision: { kind: "offset", hoursBefore: 1 },
      split: { trainSeasons: [2024], testSeasons: [2025] },
    },
    games: [{ gameId: "g" }],
  } as unknown as ModelEvaluation;
  const data = {
    consensusRows: 10,
    latestAsOf: "2026-01-01T00:00:00.000Z",
    fetches: 3,
    provider: "the-odds-api",
  };
  void it("run id is deterministic in its inputs and changes with the model version or data", () => {
    const d = new Date("2026-11-16T00:00:00Z");
    const a = buildRunId(d, [ev], data);
    assert.equal(a, buildRunId(d, [ev], data));
    assert.match(a, /^2026-11-16-[0-9a-f]{8}$/);
    assert.notEqual(a, buildRunId(d, [{ ...ev, model: { source: "m", version: "v2" } }], data));
    assert.notEqual(a, buildRunId(d, [ev], { ...data, consensusRows: 11 }));
  });
  void it("the artifact carries the split, decision, data version and evaluations without per-game rows", () => {
    const art = buildArtifact(new Date("2026-11-16T00:00:00Z"), [ev], data);
    assert.deepEqual(art.seasons, { train: [2024], test: [2025] });
    assert.equal(art.data.consensusRows, 10);
    assert.equal("games" in (art.evaluations[0] ?? {}), false);
    assert.equal(art.task, "002-market-consensus-benchmark");
  });
});
