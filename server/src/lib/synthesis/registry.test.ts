/**
 * Task 008 — the version registry, weight history and refit schedule:
 * deterministic version ids, swings and sign flips flagged between refits
 * of the same decision time, and one refit a year before the season.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyRegistry, register, versionId, weightSwings } from "./registry.ts";
import { refitDue, servedSeason, trainingSeasonsFor } from "./schedule.ts";
import type { SynthesisVersion } from "./types.ts";

const base = (w: Record<string, number>): Omit<SynthesisVersion, "id"> => ({
  decision: "kickoff − 1 h",
  method: "shrunk stacking",
  lambda: "30",
  weights: { a: 0, b: 1, w },
  samples: [],
  gate: { reportId: "r", decision: "kickoff − 1 h", eligible: Object.keys(w), excluded: [] },
  training: { seasons: [2021], rows: 10, market: "closing line" },
  seed: 1,
  resamples: 0,
});

describe("registry", () => {
  it("version ids are deterministic and change with the weights", () => {
    assert.equal(versionId(base({ m: 0.2 })), versionId(base({ m: 0.2 })));
    assert.notEqual(versionId(base({ m: 0.2 })), versionId(base({ m: 0.3 })));
    assert.match(versionId(base({})), /^syn-[0-9a-f]{12}$/);
  });

  it("flags a sign flip and a large change, not a small one", () => {
    const s = weightSwings(
      { a: 0, b: 1, w: { x: 0.3, y: 0.1, z: 0.1 } },
      { a: 0, b: 1, w: { x: -0.2, y: 0.5, z: 0.15 } },
    );
    assert.deepEqual(
      s.map((x) => [x.model, x.kind]),
      [
        ["x", "sign flip"],
        ["y", "large change"],
      ],
    );
  });

  it("registers versions in order, sets production and reports swings against the last same-decision version", () => {
    let reg = emptyRegistry();
    reg = register(reg, base({ m: 0.3 }), true).registry;
    const r = register(reg, base({ m: -0.1 }), true);
    assert.equal(r.registry.versions.length, 2);
    assert.equal(r.registry.production["kickoff − 1 h"], r.registry.versions[1].id);
    assert.equal(r.swings[0].kind, "sign flip");
  });

  it("registering an identical version again is a no-op", () => {
    const reg = register(emptyRegistry(), base({ m: 0.3 }), true).registry;
    assert.equal(register(reg, base({ m: 0.3 }), true).registry.versions.length, 1);
  });
});

describe("refit schedule", () => {
  it("serves the season that starts in August of the refit year", () => {
    assert.equal(servedSeason(new Date("2026-08-01T00:00:00Z")), 2026);
    assert.equal(servedSeason(new Date("2027-02-01T00:00:00Z")), 2026);
  });

  it("trains on every completed out-of-sample season before the served one", () => {
    assert.deepEqual(trainingSeasonsFor(2026, 2021), [2021, 2022, 2023, 2024, 2025]);
  });

  it("is due once per season, never mid-season again", () => {
    assert.equal(refitDue(2025, new Date("2026-08-02T00:00:00Z")), true);
    assert.equal(refitDue(2026, new Date("2026-11-19T00:00:00Z")), false);
    assert.equal(refitDue(null, new Date("2026-11-19T00:00:00Z")), true);
  });
});
