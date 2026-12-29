import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLoginPath, isWaitlistPath } from "./entry-paths.ts";

void describe("entry paths", () => {
  void it("recognizes the old landing address and /login, with or without a slash", () => {
    assert.equal(isWaitlistPath("/waitlist"), true);
    assert.equal(isWaitlistPath("/waitlist/"), true);
    assert.equal(isWaitlistPath("/"), false);
    assert.equal(isLoginPath("/login/"), true);
    assert.equal(isLoginPath("/log"), false);
  });
});
