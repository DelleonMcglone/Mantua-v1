/**
 * Task 010 — the guards around the lifecycle: a promotion needs a human
 * at a terminal typing the exact approval; a shadow model's failure,
 * hang or bad output never throws into the caller and is recorded; the
 * input snapshot id is shared by every model of a run and changes with
 * any input byte; recorded versions must match the frozen registry entry.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { requireHumanApproval } from "./approval.ts";
import { isolate, validForecast } from "./isolate.ts";
import { snapshotId } from "./snapshot.ts";
import { versionMatches } from "./versions.ts";

describe("requireHumanApproval", () => {
  const expected = "I approve promoting cand@2 to production for nfl-win-probability";
  it("refuses without an interactive terminal (an agent cannot approve)", () => {
    assert.throws(() => {
      requireHumanApproval({ isTTY: false, typed: expected, expected });
    }, /interactive/);
  });
  it("refuses anything but the exact statement", () => {
    assert.throws(() => {
      requireHumanApproval({ isTTY: true, typed: "yes", expected });
    }, /exact/);
    assert.doesNotThrow(() => {
      requireHumanApproval({ isTTY: true, typed: expected, expected });
    });
  });
});

describe("isolate", () => {
  it("returns the value and its latency when the model works", async () => {
    const r = await isolate("m", () => Promise.resolve(0.6), 1000);
    assert.equal(r.status, "ok");
    assert.equal(r.value, 0.6);
    assert.ok(r.latencyMs >= 0);
  });
  it("records an exception instead of throwing", async () => {
    const r = await isolate("m", () => Promise.reject(new Error("boom")), 1000);
    assert.equal(r.status, "failed");
    assert.match(r.error ?? "", /boom/);
  });
  it("gives up on a hang at the timeout, never delaying the caller beyond it", async () => {
    const t = Date.now();
    const r = await isolate("m", () => new Promise(() => undefined), 50);
    assert.equal(r.status, "timeout");
    assert.ok(Date.now() - t < 1000);
  });
  it("a shadow failure leaves the production value untouched", async () => {
    const [prod, shadow] = await Promise.all([
      isolate("prod", () => Promise.resolve(0.55), 1000),
      isolate("shadow", () => Promise.reject(new Error("bad")), 1000),
    ]);
    assert.equal(prod.value, 0.55);
    assert.equal(shadow.status, "failed");
  });
  it("only probabilities strictly inside (0, 1) with the required fields are valid output", () => {
    assert.equal(validForecast({ pHomeWin: 0.5, gameId: "g" }), true);
    assert.equal(validForecast({ pHomeWin: 1, gameId: "g" }), false);
    assert.equal(validForecast({ pHomeWin: Number.NaN, gameId: "g" }), false);
    assert.equal(validForecast({ pHomeWin: 0.5, gameId: "" }), false);
  });
});

describe("snapshotId", () => {
  it("is the same for the same inputs, whatever the order", () => {
    const a = snapshotId([
      { name: "a.csv", bytes: Buffer.from("1") },
      { name: "b.csv", bytes: Buffer.from("2") },
    ]);
    const b = snapshotId([
      { name: "b.csv", bytes: Buffer.from("2") },
      { name: "a.csv", bytes: Buffer.from("1") },
    ]);
    assert.equal(a, b);
    assert.match(a, /^snap-[0-9a-f]{16}$/);
  });
  it("changes with any byte of any input", () => {
    const a = snapshotId([{ name: "a.csv", bytes: Buffer.from("1") }]);
    assert.notEqual(a, snapshotId([{ name: "a.csv", bytes: Buffer.from("2") }]));
  });
});

describe("versionMatches", () => {
  it("a recorded version counts only if it is the frozen registry version", () => {
    assert.equal(
      versionMatches(
        { model: "m", version: "1.0.0+abc" },
        { model: "m", modelVersion: "1.0.0+abc" },
      ),
      true,
    );
    assert.equal(
      versionMatches(
        { model: "m", version: "1.0.0+abc" },
        { model: "m", modelVersion: "1.0.0+def" },
      ),
      false,
    );
  });
});
