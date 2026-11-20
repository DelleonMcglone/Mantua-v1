/**
 * Task 010 — the model lifecycle's transitions: valid and invalid ones,
 * the frozen hash on entering shadow, new versions as new records, and
 * market consensus when a slot has no production model.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { command } from "./commands.ts";
import { replay, servingOf } from "./events.ts";
import { approval, base, SERVABLE, setup, SLOT } from "./lifecycle-fixture.ts";

describe("lifecycle transitions", () => {
  it("development → shadow → production, logged in order", () => {
    const r = replay(setup());
    assert.equal(r.models.find((m) => m.model === "est")?.state, "production");
    assert.equal(r.models.find((m) => m.model === "cand")?.state, "shadow");
    assert.deepEqual(servingOf(r, SLOT), { model: "est", version: "1" });
  });

  it("refuses invalid transitions", () => {
    const ev = setup();
    assert.throws(
      () =>
        command(
          ev,
          { ...base, kind: "promote", model: "nope", version: "1", approval, evidence: "r" },
          SERVABLE,
        ),
      /not registered/,
    );
    assert.throws(
      () =>
        command(
          ev,
          { ...base, kind: "enter-shadow", model: "cand", version: "2", frozenHash: "h" },
          SERVABLE,
        ),
      /development/,
    );
    assert.throws(
      () => command(ev, { ...base, kind: "register", model: "cand", version: "2" }, SERVABLE),
      /already registered/,
    );
    assert.throws(
      () => command(ev, { ...base, kind: "retire", model: "est", version: "1" }, SERVABLE),
      /production/,
    );
  });

  it("entering shadow needs a frozen hash", () => {
    const ev = [command([], { ...base, kind: "register", model: "x", version: "1" }, SERVABLE)];
    assert.throws(
      () => command(ev, { ...base, kind: "enter-shadow", model: "x", version: "1" }, SERVABLE),
      /frozen hash/,
    );
  });

  it("a new version is a separate record with its own state", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, kind: "register", model: "cand", version: "3" }, SERVABLE)];
    const r = replay(ev);
    assert.deepEqual(
      r.models.filter((m) => m.model === "cand").map((m) => [m.version, m.state]),
      [
        ["2", "shadow"],
        ["3", "development"],
      ],
    );
  });

  it("with no production model the slot serves market consensus", () => {
    const ev = [command([], { ...base, kind: "register", model: "x", version: "1" }, SERVABLE)];
    assert.equal(servingOf(replay(ev), SLOT), "market consensus");
  });
});
