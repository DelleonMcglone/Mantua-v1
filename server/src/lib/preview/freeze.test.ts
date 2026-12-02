import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assemble } from "./assemble.ts";
import { changes, validity, type Current, type Frozen } from "./freeze.ts";
import { frame, snapshot, T0 } from "./preview-fake.ts";
import { previewSettingsAt, readPreviewSettings } from "./settings.ts";

const frozen: Frozen = {
  expiresAt: T0 + 60_000,
  worstPrice: 0.46,
  specVersion: 3,
  call: "Actionable",
};
const now = (over: Partial<Current> = {}): Current => ({
  at: T0 + 10_000,
  worstPrice: 0.46,
  stale: false,
  staleReasons: [],
  specVersion: 3,
  call: "Actionable",
  status: "open",
  ...over,
});
const TOL = previewSettingsAt(readPreviewSettings(), T0).settings.priceTolerance;

void describe("freezing, expiry and invalidation (Task 028)", () => {
  void it("reads expiry and tolerance from versioned settings", () => {
    const v = previewSettingsAt(readPreviewSettings(), T0);
    assert.deepEqual(
      [v.version, v.settings.expirySeconds, v.settings.priceTolerance],
      [1, 60, 0.01],
    );
  });
  void it("is valid inside its expiry and tolerance", () => {
    assert.deepEqual(validity(frozen, now(), TOL), { valid: true, reasons: [] });
    assert.ok(validity(frozen, now({ worstPrice: 0.469 }), TOL).valid);
  });
  void it("expires by time", () => {
    assert.deepEqual(validity(frozen, now({ at: T0 + 60_001 }), TOL).reasons, [
      "expired at 2026-11-29T17:01:00.000Z",
    ]);
  });
  void it("expires as soon as the worst price moves by the tolerance, either way", () => {
    assert.match(
      validity(frozen, now({ worstPrice: 0.47 }), TOL).reasons[0] ?? "",
      /moved from 0.46 to 0.47/,
    );
    assert.equal(validity(frozen, now({ worstPrice: 0.45 }), TOL).valid, false);
    assert.equal(validity(frozen, now({ worstPrice: null }), TOL).valid, false);
  });
  void it("is invalid at once on stale data, a paused market, a rules change or a call change", () => {
    const r = validity(
      frozen,
      now({
        stale: true,
        staleReasons: ["feed_not_confirmed"],
        status: "paused",
        specVersion: 4,
        call: "Pass",
      }),
      TOL,
    ).reasons;
    assert.deepEqual(r, [
      "stale data: feed_not_confirmed",
      "the market is paused, not open",
      "the contract's rules changed (spec version 3 → 4)",
      "Mantua's call changed from Actionable to Pass",
    ]);
  });
  void it("a refresh lists what changed", () => {
    const a = assemble(snapshot(), frame());
    const b = assemble(
      snapshot({
        call: { ...snapshot().call, call: "Wait" },
        executable: { ...snapshot().executable, worstPrice: 0.47 },
        size: { ...snapshot().size, chosen: 120 },
      }),
      frame({ id: "pv-2", input: { ...frame().input, size: 120 }, refreshedFrom: "pv-1" }),
    );
    assert.deepEqual(changes(a, b), [
      { key: "call", label: "Mantua's call", before: "Actionable", after: "Wait" },
      { key: "input.size", label: "Your size", before: 100, after: 120 },
      { key: "worst_price", label: "Worst price for this size", before: 0.46, after: 0.47 },
      { key: "chosen_size", label: "Your size", before: 100, after: 120 },
    ]);
    assert.deepEqual(changes(a, assemble(snapshot(), frame({ id: "pv-3" }))), []);
  });
});
