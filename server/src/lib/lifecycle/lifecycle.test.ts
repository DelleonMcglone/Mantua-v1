/**
 * Task 010 — the model lifecycle: valid and invalid transitions, exactly
 * one production model per slot, market consensus when there is none,
 * promotion only with recorded approval and evidence, the previous
 * production model kept in shadow, rollback, the kill switch, automatic
 * demotion (never a replacement), retirement, and new versions as new
 * records.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { command } from "./commands.ts";
import { replay, servingOf } from "./events.ts";
import type { LifecycleEvent } from "./events.ts";

const SLOT = "nfl-win-probability";
const approval = { by: "owner", statement: "I approve" };
const base = { slot: SLOT, actor: "test", reason: "test" };
const SERVABLE = new Set(["est", "cand"]);

function setup(): LifecycleEvent[] {
  let ev: LifecycleEvent[] = [];
  const add = (i: Parameters<typeof command>[1]) => {
    ev = [...ev, command(ev, i, SERVABLE)];
  };
  add({ ...base, kind: "register", model: "est", version: "1" });
  add({ ...base, kind: "enter-shadow", model: "est", version: "1", frozenHash: "h1" });
  add({ ...base, kind: "promote", model: "est", version: "1", approval, evidence: "r0" });
  add({ ...base, kind: "register", model: "cand", version: "2" });
  add({ ...base, kind: "enter-shadow", model: "cand", version: "2", frozenHash: "h2" });
  return ev;
}

describe("lifecycle transitions", () => {
  it("development → shadow → production, logged in order", () => {
    const r = replay(setup());
    assert.equal(r.models.find((m) => m.model === "est")?.state, "production");
    assert.equal(r.models.find((m) => m.model === "cand")?.state, "shadow");
    assert.deepEqual(servingOf(r, SLOT), { model: "est", version: "1" });
  });

  it("refuses invalid transitions", () => {
    const ev = setup();
    assert.throws(() => command(ev, { ...base, kind: "promote", model: "nope", version: "1", approval, evidence: "r" }, SERVABLE), /not registered/);
    assert.throws(() => command(ev, { ...base, kind: "enter-shadow", model: "cand", version: "2", frozenHash: "h" }, SERVABLE), /development/);
    assert.throws(() => command(ev, { ...base, kind: "register", model: "cand", version: "2" }, SERVABLE), /already registered/);
    assert.throws(() => command(ev, { ...base, kind: "retire", model: "est", version: "1" }, SERVABLE), /production/);
  });

  it("entering shadow needs a frozen hash", () => {
    const ev = [command([], { ...base, kind: "register", model: "x", version: "1" }, SERVABLE)];
    assert.throws(() => command(ev, { ...base, kind: "enter-shadow", model: "x", version: "1" }, SERVABLE), /frozen hash/);
  });

  it("a new version is a separate record with its own state", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, kind: "register", model: "cand", version: "3" }, SERVABLE)];
    const r = replay(ev);
    assert.deepEqual(r.models.filter((m) => m.model === "cand").map((m) => [m.version, m.state]), [["2", "shadow"], ["3", "development"]]);
  });

  it("with no production model the slot serves market consensus", () => {
    const ev = [command([], { ...base, kind: "register", model: "x", version: "1" }, SERVABLE)];
    assert.equal(servingOf(replay(ev), SLOT), "market consensus");
  });
});

describe("promotion", () => {
  it("needs a recorded approval and an evidence report", () => {
    const ev = setup();
    assert.throws(() => command(ev, { ...base, kind: "promote", model: "cand", version: "2", evidence: "r1" }, SERVABLE), /approval/);
    assert.throws(() => command(ev, { ...base, kind: "promote", model: "cand", version: "2", approval: { by: "", statement: "" }, evidence: "r1" }, SERVABLE), /approval/);
    assert.throws(() => command(ev, { ...base, kind: "promote", model: "cand", version: "2", approval }, SERVABLE), /evidence/);
  });

  it("refuses a model the serving path cannot run", () => {
    const ev = setup();
    assert.throws(() => command(ev, { ...base, kind: "promote", model: "cand", version: "2", approval, evidence: "r1" }, new Set(["est"])), /serving implementation/);
  });

  it("moves the previous production model to shadow, never deletes it", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, kind: "promote", model: "cand", version: "2", approval, evidence: "r1" }, SERVABLE)];
    const r = replay(ev);
    assert.equal(r.models.find((m) => m.model === "est")?.state, "shadow");
    assert.equal(r.models.filter((m) => m.state === "production").length, 1);
    assert.deepEqual(servingOf(r, SLOT), { model: "cand", version: "2" });
  });

  it("rollback restores the previous production model in one command, logged", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, kind: "promote", model: "cand", version: "2", approval, evidence: "r1" }, SERVABLE)];
    ev = [...ev, command(ev, { ...base, kind: "rollback" }, SERVABLE)];
    const r = replay(ev);
    assert.deepEqual(servingOf(r, SLOT), { model: "est", version: "1" });
    assert.equal(r.models.find((m) => m.model === "cand")?.state, "shadow");
    assert.equal(ev.at(-1)?.kind, "rollback");
  });

  it("rollback without a previous production model is refused", () => {
    assert.throws(() => command(setup(), { ...base, kind: "rollback" }, SERVABLE), /previous production/);
  });
});

describe("kill switch and automatic demotion", () => {
  it("the kill switch falls back to market consensus at once; restoring needs approval", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, kind: "kill" }, SERVABLE)];
    assert.equal(servingOf(replay(ev), SLOT), "market consensus");
    assert.throws(() => command(ev, { ...base, kind: "kill" }, SERVABLE), /already/);
    assert.throws(() => command(ev, { ...base, kind: "restore" }, SERVABLE), /approval/);
    ev = [...ev, command(ev, { ...base, kind: "restore", approval }, SERVABLE)];
    assert.deepEqual(servingOf(replay(ev), SLOT), { model: "est", version: "1" });
  });

  it("automatic demotion falls back to market consensus and replaces nothing", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, actor: "automatic", kind: "demote", evidence: "shadow-report-x" }, SERVABLE)];
    const r = replay(ev);
    assert.equal(servingOf(r, SLOT), "market consensus");
    assert.equal(r.models.find((m) => m.model === "est")?.state, "shadow");
    assert.equal(r.models.filter((m) => m.state === "production").length, 0);
    assert.throws(() => command(ev, { ...base, kind: "rollback" }, SERVABLE), /production/);
  });

  it("a retired model is terminal", () => {
    let ev = setup();
    ev = [...ev, command(ev, { ...base, kind: "retire", model: "cand", version: "2" }, SERVABLE)];
    assert.throws(() => command(ev, { ...base, kind: "promote", model: "cand", version: "2", approval, evidence: "r" }, SERVABLE), /retired/);
  });
});
