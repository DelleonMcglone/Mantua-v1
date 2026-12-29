import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CURRENT_DECLARATION,
  dropDeclaration,
  firstSignInStep,
  heldDeclaration,
  keepDeclaration,
  markDevice,
  markUnderage,
  type AttestationStorage,
} from "./pending-attestation.ts";

function memory(): AttestationStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}
const blocked: AttestationStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};
const HOUR = 3_600_000;

void describe("a declaration made before signing in", () => {
  void it("is held for an hour, then asked again", () => {
    const s = memory();
    assert.equal(firstSignInStep(s, memory(), 0), "age");
    keepDeclaration(s, 1000);
    assert.deepEqual(heldDeclaration(s, 1000 + HOUR - 1), CURRENT_DECLARATION);
    assert.equal(firstSignInStep(s, memory(), 2000), "login");
    assert.equal(heldDeclaration(s, 1000 + HOUR), null);
    assert.equal(heldDeclaration(s, 0), null, "a clock that went back");
    dropDeclaration(s);
    assert.equal(heldDeclaration(s, 2000), null);
  });
  void it("is not taken from another wording or from junk", () => {
    const s = memory();
    keepDeclaration(s, 0);
    const [key, value] = [...s.map][0] ?? ["", ""];
    for (const field of ["ageThreshold", "attestationVersion", "termsVersion", "privacyVersion"]) {
      const held = JSON.parse(value) as Record<string, unknown>;
      s.map.set(key, JSON.stringify({ ...held, [field]: "2020-01-01" }));
      assert.equal(heldDeclaration(s, 1), null, field);
    }
    for (const junk of ["{", "null", "[]", '"x"']) {
      s.map.set(key, junk);
      assert.equal(heldDeclaration(s, 1), null);
    }
  });
  void it("is withdrawn by an under-age disclosure, which stops sign-in in this tab", () => {
    const s = memory();
    const device = memory();
    markDevice(device);
    keepDeclaration(s, 0);
    markUnderage(s);
    assert.equal(heldDeclaration(s, 1), null);
    assert.equal(firstSignInStep(s, device, 1), "blocked");
  });
  void it("is not asked for where a confirmed account has signed in", () => {
    const device = memory();
    markDevice(device);
    assert.equal(firstSignInStep(memory(), device, 0), "login");
  });
  void it("is asked for when storage is blocked", () => {
    keepDeclaration(blocked, 0);
    markUnderage(blocked);
    markDevice(blocked);
    assert.equal(firstSignInStep(blocked, blocked, 0), "age");
  });
});
