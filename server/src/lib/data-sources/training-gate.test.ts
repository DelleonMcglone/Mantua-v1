import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { mayTrainOn, SHADOW_ELO_TRAINING_SOURCES } from "./training-gate.ts";

const SRC = resolve(import.meta.dirname, "../..");

void test("ESPN model training is suspended, so the shadow Elo recorders may not run", () => {
  assert.equal(mayTrainOn("test-shadow", SHADOW_ELO_TRAINING_SOURCES), false);
});

void test("a registered training source is allowed; an unknown or mixed set is not", () => {
  assert.equal(mayTrainOn("test-ok", ["retrosheet"]), true);
  assert.equal(mayTrainOn("test-unknown", ["no-such-source"]), false);
  assert.equal(mayTrainOn("test-mixed", ["retrosheet", "espn-site-api"]), false);
});

void test("both recorders are behind the registry, not only their switches", () => {
  for (const [file, call] of [
    ["routes/cron-schedule-sync.ts", "recordScheduleShadow("],
    ["routes/cron-live-sync.ts", "recordShadowForecastRows("],
  ] as const) {
    const text = readFileSync(resolve(SRC, file), "utf8");
    const at = text.indexOf(call);
    assert.ok(at > 0, `${file}: ${call} not found`);
    const before = text.slice(Math.max(0, at - 700), at);
    assert.ok(/mayTrainOn\(/.test(before), `${file}: ${call} is not gated by mayTrainOn`);
  }
});
