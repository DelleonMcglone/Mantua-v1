import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  ageStatement,
  canContinue,
  eligibilityGate,
  TERMS_STATEMENT,
  type AttestationState,
  type EligibilityWire,
} from "./eligibility-core.ts";

const wire = (state: AttestationState): EligibilityWire => ({
  attestation: { state },
  required: {
    ageThreshold: 18,
    attestationVersion: "2026-12-23",
    termsVersion: "2026-10-02",
    privacyVersion: "2026-10-02",
  },
});

test("a browser that is only browsing is never asked", () => {
  assert.equal(
    eligibilityGate({ authenticated: false, loaded: false, eligibility: null }),
    "hidden",
  );
  assert.equal(
    eligibilityGate({ authenticated: false, loaded: true, eligibility: wire("missing") }),
    "hidden",
  );
});

test("a signed-in user is held while unknown, asked until confirmed, then clear", () => {
  assert.equal(
    eligibilityGate({ authenticated: true, loaded: false, eligibility: null }),
    "loading",
  );
  for (const state of ["missing", "declined", "outdated"] as const) {
    assert.equal(
      eligibilityGate({ authenticated: true, loaded: true, eligibility: wire(state) }),
      "required",
    );
  }
  assert.equal(
    eligibilityGate({ authenticated: true, loaded: true, eligibility: wire("valid") }),
    "clear",
  );
});

test("known ineligibility is blocked, not asked again", () => {
  for (const state of ["underage", "invalidated"] as const) {
    assert.equal(
      eligibilityGate({ authenticated: true, loaded: true, eligibility: wire(state) }),
      "blocked",
    );
  }
});

test("a failed read is not a pass", () => {
  assert.equal(
    eligibilityGate({ authenticated: true, loaded: true, eligibility: null }),
    "unavailable",
  );
});

test("continue needs both confirmations", () => {
  assert.equal(canContinue({ age: false, terms: false, saving: false }), false);
  assert.equal(canContinue({ age: true, terms: false, saving: false }), false);
  assert.equal(canContinue({ age: false, terms: true, saving: false }), false);
  assert.equal(canContinue({ age: true, terms: true, saving: true }), false);
  assert.equal(canContinue({ age: true, terms: true, saving: false }), true);
});

test("the confirmations use the specified wording", () => {
  assert.equal(ageStatement(18), "I confirm that I am at least 18 years old");
  assert.equal(
    TERMS_STATEMENT,
    "I agree to the Terms of Service and acknowledge the Privacy Policy.",
  );
});
