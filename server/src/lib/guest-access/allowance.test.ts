import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GLOBAL_DAILY_LIMIT,
  guestHistory,
  NETWORK_DAILY_ATTEMPTS,
  NETWORK_DAILY_LIMIT,
  outcomeOf,
  refusalFor,
  REFUSALS,
} from "./allowance.ts";

const none = { answered: 0, held: 0, network: 0, attempts: 0, global: 0 };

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
    assert.equal(refusalFor({ ...none, attempts: NETWORK_DAILY_ATTEMPTS }), "network_limit");
    assert.equal(refusalFor({ ...none, global: GLOBAL_DAILY_LIMIT }), "global_limit");
  });

  void it("never calls the allowance free", () => {
    for (const r of Object.values(REFUSALS)) assert.doesNotMatch(r.error, /free/i);
  });

  void it("uses up a question only when it was answered", () => {
    const t = (failed: boolean, answerSent: boolean) => outcomeOf({ failed, answerSent });
    assert.equal(t(false, true), "answered");
    assert.equal(t(false, false), "abandoned", "left early, or the turn ended with no answer");
    assert.equal(t(true, true), "failed", "a fault partway through");
    assert.equal(t(true, false), "failed");
  });

  void it("trims a visitor's history to six turns that open with their own", () => {
    const h = (roles: string) =>
      Array.from(roles, (r, i) => ({ role: r === "u" ? "user" : "assistant", i }));
    const kept = (roles: string) =>
      guestHistory(h(roles))
        .map((t) => t.role[0])
        .join("");
    assert.equal(kept("uauauaua"), "uauaua");
    assert.equal(kept("uauuauu"), "uuauu");
    assert.equal(kept("aaa"), "");
  });
});
