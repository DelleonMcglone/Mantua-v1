import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { T0 } from "./engine-fake.ts";
import { canMove, move } from "./lifecycle.ts";
import { generousChanges, readSimSettings, simSettingsAt } from "./settings.ts";
import type { WorkingOrder } from "./types.ts";

describe("the order lifecycle", () => {
  it("allows only the documented moves and records each with its reason", () => {
    assert.ok(canMove("new", "accepted") && canMove("new", "rejected"));
    assert.ok(canMove("partially_filled", "partially_filled") && canMove("accepted", "expired"));
    assert.ok(
      !canMove("filled", "cancelled") &&
        !canMove("rejected", "accepted") &&
        !canMove("new", "filled"),
    );
    const o = { id: "o", state: "new", filled: 0n } as WorkingOrder;
    assert.deepEqual(move(o, "accepted", T0, "every check passed"), {
      orderId: "o",
      at: T0,
      state: "accepted",
      reason: "every check passed",
      filled: 0n,
    });
    assert.throws(() => move(o, "new", T0, "x"), /cannot become new/);
  });
});
describe("simulation settings", () => {
  const base = readSimSettings().versions[0];
  const file = (v2: Record<string, unknown>) => {
    const doc = JSON.parse(
      readFileSync(new URL("../../../../docs/paper/sim-settings.json", import.meta.url), "utf8"),
    ) as { versions: unknown[] };
    doc.versions.push({
      ...base,
      validFrom: "2026-12-01T00:00:00Z",
      recordedAt: "2026-11-30T00:00:00Z",
      version: 2,
      ...v2,
    });
    const p = join(mkdtempSync(join(tmpdir(), "sim-")), "s.json");
    writeFileSync(p, JSON.stringify(doc));
    return pathToFileURL(p);
  };
  it("names the settings a version makes more generous", () => {
    assert.deepEqual(
      generousChanges(base.settings, {
        ...base.settings,
        latencyMs: 500,
        atLimitFillShare: 0.5,
        impactWindowMs: 600_000,
      }),
      ["latencyMs", "atLimitFillShare"],
    );
  });
  it("accepts a more conservative version at once", () => {
    const r = readSimSettings(file({ settings: { ...base.settings, latencyMs: 3000 } }));
    assert.equal(simSettingsAt(r.versions, Date.parse("2026-12-02"))?.version, 2);
  });
  it("refuses a more generous version without the owner's confirmation; the one before stays", () => {
    const r = readSimSettings(file({ settings: { ...base.settings, atLimitFillShare: 0.5 } }));
    assert.deepEqual(r.refused, [
      {
        version: 2,
        why: "makes atLimitFillShare more generous without the owner's confirmation and note",
      },
    ]);
    assert.equal(simSettingsAt(r.versions, Date.parse("2026-12-02"))?.version, 1);
    const ok = readSimSettings(
      file({
        settings: { ...base.settings, atLimitFillShare: 0.5 },
        ownerConfirmed: true,
        note: "owner: queue data shows more",
      }),
    );
    assert.equal(ok.versions.length, 2);
  });
});
