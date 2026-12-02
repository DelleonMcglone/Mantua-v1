import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  betaGate,
  isLoginPath,
  isWaitlistPath,
  readAccessReply,
  readAccessStatus,
} from "./landing-core.ts";

void describe("readAccessReply", () => {
  void it("maps the server's replies to the form's states", () => {
    assert.deepEqual(readAccessReply(200, { ok: true }), { kind: "granted" });
    assert.deepEqual(readAccessReply(401, { error: "That code didn't work." }), {
      kind: "error",
      message: "That code didn't work.",
    });
    assert.deepEqual(readAccessReply(401, null), {
      kind: "error",
      message: "That code didn't work.",
    });
    assert.match((readAccessReply(400, null) as { message: string }).message, /access code/);
    assert.match((readAccessReply(429, null) as { message: string }).message, /wait/);
    assert.match((readAccessReply(500, null) as { message: string }).message, /Try again/);
    assert.equal(readAccessReply(200, {}).kind, "error", "a 200 without ok is not a pass");
  });
});

void describe("readAccessStatus", () => {
  void it("reads granted / denied, and nothing from a failure", () => {
    assert.equal(readAccessStatus(200, { granted: true }), "granted");
    assert.equal(readAccessStatus(200, { granted: false }), "denied");
    assert.equal(readAccessStatus(404, { granted: true }), null);
    assert.equal(readAccessStatus(200, null), null);
    assert.equal(readAccessStatus(200, { granted: "yes" }), null);
  });
});

void describe("betaGate", () => {
  const gate = (
    access: "checking" | "granted" | "denied",
    routeKind = "home",
    authenticated = false,
  ) => betaGate({ access, authenticated, routeKind });

  void it("holds every in-app route until the code is entered", () => {
    for (const kind of ["home", "market", "profile", "agent", "analyze", "discover", "combos"]) {
      assert.equal(gate("denied", kind), "landing", kind);
    }
  });

  void it("waits for the server rather than flashing the landing page", () => {
    assert.equal(gate("checking"), "checking");
  });

  void it("lets a visitor with access, or a signed-in user, into the app", () => {
    assert.equal(gate("granted"), "app");
    assert.equal(gate("denied", "home", true), "app");
    assert.equal(gate("checking", "market", true), "app");
  });

  void it("never holds the public legal and docs pages", () => {
    assert.equal(gate("denied", "legal"), "app");
    assert.equal(gate("denied", "docs"), "app");
  });

  void it("a browser that signed in this session stays on the home page after signing out (PR #159)", () => {
    assert.equal(
      betaGate({ access: "denied", authenticated: false, routeKind: "home", beenIn: true }),
      "app",
    );
    assert.equal(
      betaGate({ access: "denied", authenticated: false, routeKind: "home", beenIn: false }),
      "landing",
    );
  });
});

void describe("paths", () => {
  void it("recognizes the old landing URL and /login, with or without a slash", () => {
    assert.equal(isWaitlistPath("/waitlist"), true);
    assert.equal(isWaitlistPath("/waitlist/"), true);
    assert.equal(isWaitlistPath("/"), false);
    assert.equal(isLoginPath("/login/"), true);
    assert.equal(isLoginPath("/log"), false);
  });
});
