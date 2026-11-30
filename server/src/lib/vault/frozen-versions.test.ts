/**
 * The frozen model versions the live record is kept under must not move
 * by accident. Every live forecast is stamped with a registry version plus
 * a hash of the model family's whole import closure (freeze.ts), so an
 * edit to ANY file in that closure, even a comment or a type, starts a
 * new version: the registered model stops collecting games and the new
 * rows belong to a version nobody registered. PR #310 did this on
 * 2026-11-29 by adding a type to lib/sports/provider.ts.
 *
 * If this test fails you changed a file a frozen model is built from.
 *   - Not meant to change the model: move your change out of the closure
 *     (the failure message lists what the closure holds).
 *   - Meant to change the model: that is a new version. It needs the
 *     owner's registration in the lifecycle log (docs/runbook-shadow-mode.md)
 *     before this pin is updated, never after.
 */

import assert from "node:assert/strict";
import { relative, resolve } from "node:path";
import { test } from "node:test";

import { INITIAL_SERVING } from "../lifecycle/slot-read.ts";
import { FAMILIES, familyHash, frozenVersion, importClosure, type Family } from "./freeze.ts";

const SRC = resolve(import.meta.dirname, "../..");

/** The versions registered in the lifecycle log (migration 0041, Task 010). */
const REGISTERED: Record<Family, { registry: string; version: string; models: string }> = {
  "task-003": {
    registry: "task-003",
    version: "task-003+82bd451eb7f9",
    models: "v_fix_structural (production) and the other Task 003 versions",
  },
  "task-004-005": {
    registry: "task-004",
    version: "task-004+0f45c5191a20",
    models: "v_adjustments (shadow) and the nine Task 004-005 models, by the same hash",
  },
};

for (const family of Object.keys(FAMILIES) as Family[]) {
  void test(`frozen version of ${family} is the registered one`, () => {
    const want = REGISTERED[family];
    const got = frozenVersion(want.registry, familyHash(family, SRC));
    const closure = importClosure(resolve(SRC, FAMILIES[family]))
      .map((f) => relative(SRC, f))
      .sort()
      .join("\n  ");
    assert.equal(
      got,
      want.version,
      `A file in the frozen closure of ${want.models} changed. Live forecasts would be recorded under ${got}, not the registered ${want.version}. Files in the closure:\n  ${closure}`,
    );
  });
}

void test("the production estimator's pinned version is the slot's initial entry", () => {
  assert.equal(REGISTERED["task-003"].version, INITIAL_SERVING.version);
});
