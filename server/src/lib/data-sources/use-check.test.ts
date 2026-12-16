import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkSourceUse, guardSourceUse, PROVIDER_SOURCE } from "./use-check.ts";
import { DATA_SOURCES } from "./registry.ts";

void describe("source use at ingest and settlement (Track D4)", () => {
  void it("maps every adapter to a registered source", () => {
    const ids = new Set(DATA_SOURCES.map((s) => s.id));
    for (const id of Object.values(PROVIDER_SOURCE)) assert.ok(ids.has(id), id);
  });

  void it("allows both NFL providers to be stored (Sportradar cleared under D-185)", () => {
    assert.deepEqual(checkSourceUse("espn", "ingest_store"), { ok: true });
    assert.deepEqual(checkSourceUse("sportradar", "ingest_store"), { ok: true });
    assert.equal(checkSourceUse("sportradar", "redistribute").ok, false);
    assert.equal(checkSourceUse("nobody", "ingest_store").ok, false);
  });

  void it("refuses only when enforcement is on", () => {
    assert.equal(guardSourceUse("sportradar", "ingest_store", "test", true), true);
    assert.equal(guardSourceUse("nobody", "ingest_store", "test", false), true);
    assert.equal(guardSourceUse("nobody", "ingest_store", "test", true), false);
  });
});
