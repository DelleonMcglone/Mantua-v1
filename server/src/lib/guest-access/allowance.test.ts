import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GLOBAL_DAILY_LIMIT,
  NETWORK_DAILY_LIMIT,
  outcomeOf,
  refusalFor,
  REFUSALS,
} from "./allowance.ts";

const none = { answered: 0, held: 0, network: 0, global: 0 };

void describe("the guest question allowance", () => {
  void it("allows three questions and refuses the fourth", () => {
    for (const answered of [0, 1, 2]) assert.equal(refusalFor({ ...none, answered }), null);
    assert.equal(refusalFor({ ...none, answered: 3 }), "used_up");
  });

  void it("counts questions in flight, and does not ask for a sign-in over them", () => {
    assert.equal(refusalFor({ ...none, answered: 2, held: 1 }), "busy");
    assert.equal(refusalFor({ ...none, held: 3 }), "busy");
    assert.equal(REFUSALS.busy.status, 429);
  });

  void it("stops at the network and overall ceilings", () => {
    assert.equal(refusalFor({ ...none, network: NETWORK_DAILY_LIMIT }), "network_limit");
    assert.equal(refusalFor({ ...none, global: GLOBAL_DAILY_LIMIT }), "global_limit");
  });

  void it("never calls the allowance free", () => {
    for (const r of Object.values(REFUSALS)) assert.doesNotMatch(r.error, /free/i);
  });

  void it("uses up a question only when it was answered", () => {
    const t = (failed: boolean, textSent: boolean, finished: boolean) =>
      outcomeOf({ failed, textSent, finished });
    assert.equal(t(false, true, true), "answered");
    assert.equal(t(false, true, false), "answered", "left partway through the answer");
    assert.equal(t(false, false, false), "abandoned", "left before any of it");
    assert.equal(t(true, true, false), "failed", "a fault partway through");
    assert.equal(t(true, true, true), "failed", "the lookup never finished");
    assert.equal(t(false, false, true), "failed", "an empty reply");
  });
});
