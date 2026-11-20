/**
 * Task 010 — the lifecycle tests' shared log: an estimator registered,
 * frozen and promoted with approval, and a candidate registered and in
 * shadow. Test support only.
 */

import { command } from "./commands.ts";
import type { LifecycleEvent } from "./events.ts";

export const SLOT = "nfl-win-probability";
export const approval = { by: "owner", statement: "I approve" };
export const base = { slot: SLOT, actor: "test", reason: "test" };
export const SERVABLE = new Set(["est", "cand"]);

export function setup(): LifecycleEvent[] {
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
