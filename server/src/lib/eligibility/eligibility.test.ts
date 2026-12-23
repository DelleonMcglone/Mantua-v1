import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AGE_ATTESTATION_VERSION,
  attestationStanding,
  type AttestationEvent,
  type AttestationStanding,
} from "./attestation.ts";
import {
  decideEligibility,
  messageFor,
  MESSAGES,
  type DecisionInput,
  type LocationEvidence,
} from "./decide.ts";
import {
  JURISDICTION_CODES,
  isJurisdictionCode,
  policyInForce,
  type PolicyRecord,
} from "./jurisdictions.ts";
import {
  eligibilityStatus,
  evaluateEligibility,
  noSources,
  type DecisionRecord,
  type EligibilityDeps,
} from "./service.ts";

/**
 * Age gating spec, section 9 — the acceptance cases that phases 1 to 3 can
 * answer: the attestation states, the jurisdiction statuses, and the
 * decision for every missing, stale or failing input.
 */
const T0 = new Date("2026-12-23T12:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

function event(
  kind: string,
  minutes: number,
  over: Partial<AttestationEvent> = {},
): AttestationEvent {
  const confirmed = kind === "confirmed";
  return {
    kind,
    ageThreshold: confirmed ? 18 : null,
    attestationVersion: confirmed ? AGE_ATTESTATION_VERSION : null,
    termsVersion: confirmed ? "2026-10-02" : null,
    privacyVersion: confirmed ? "2026-10-02" : null,
    createdAt: at(minutes),
    ...over,
  };
}

void describe("age attestation standing", () => {
  void it("no record is missing; a refusal is declined; a confirmation is valid", () => {
    assert.equal(attestationStanding([]).state, "missing");
    assert.equal(attestationStanding([event("declined", 0)]).state, "declined");
    const valid = attestationStanding([event("declined", 0), event("confirmed", 1)]);
    assert.equal(valid.state, "valid");
    assert.equal(valid.confirmedThreshold, 18);
  });

  void it("a changed declaration or a higher required age makes it outdated", () => {
    const old = attestationStanding([event("confirmed", 0, { attestationVersion: "2025-01-01" })]);
    assert.equal(old.state, "outdated");
    assert.equal(attestationStanding([event("confirmed", 0)], 21).state, "outdated");
    assert.equal(
      attestationStanding([event("confirmed", 0, { ageThreshold: 21 })], 21).state,
      "valid",
    );
  });

  void it("an under-age disclosure blocks, and confirming again does not undo it", () => {
    const events = [event("confirmed", 0), event("underage", 1), event("confirmed", 2)];
    assert.equal(attestationStanding(events).state, "underage");
  });

  void it("a review withdraws a declaration; clearing asks the user to declare again", () => {
    const withdrawn = [event("confirmed", 0), event("invalidated", 1)];
    assert.equal(attestationStanding(withdrawn).state, "invalidated");
    assert.equal(attestationStanding([...withdrawn, event("confirmed", 2)]).state, "invalidated");
    const cleared = [...withdrawn, event("review_cleared", 3)];
    assert.equal(attestationStanding(cleared).state, "missing");
    assert.equal(attestationStanding([...cleared, event("confirmed", 4)]).state, "valid");
  });

  void it("reads events by time, not by the order they arrive, and ignores unknown kinds", () => {
    const shuffled = [event("confirmed", 2), event("underage", 1), event("mystery", 3)];
    assert.equal(attestationStanding(shuffled).state, "underage");
    assert.equal(attestationStanding([event("mystery", 0)]).state, "missing");
  });
});

function policy(over: Partial<PolicyRecord> = {}): PolicyRecord {
  return {
    policyVersion: 1,
    jurisdiction: "US-NJ",
    product: "sports_event_contracts",
    status: "ALLOWED",
    minAge: 18,
    ageAssurance: "self_attestation",
    effectiveFrom: at(-60),
    effectiveTo: null,
    ...over,
  };
}

void describe("jurisdiction policy in force", () => {
  void it("lists 50 states, DC and five territories, and nothing international", () => {
    assert.equal(JURISDICTION_CODES.length, 56);
    assert.equal(isJurisdictionCode("US-DC"), true);
    assert.equal(isJurisdictionCode("US-PR"), true);
    assert.equal(isJurisdictionCode("CA-ON"), false);
    assert.equal(isJurisdictionCode("GB"), false);
  });

  void it("every jurisdiction is UNREVIEWED until a row says otherwise", () => {
    for (const code of JURISDICTION_CODES) {
      const inForce = policyInForce([], code, "sports_event_contracts", T0);
      assert.equal(inForce.status, "UNREVIEWED");
      assert.equal(inForce.policyVersion, null);
    }
    const other = policyInForce([policy()], "US-NY", "sports_event_contracts", T0);
    assert.equal(other.status, "UNREVIEWED");
  });

  void it("the newest row in effect wins; a future row waits; a lapsed row reverts to UNREVIEWED", () => {
    const rows = [
      policy({ policyVersion: 1 }),
      policy({ policyVersion: 2, status: "SUSPENDED" }),
      policy({ policyVersion: 3, status: "ALLOWED", effectiveFrom: at(60) }),
    ];
    assert.equal(policyInForce(rows, "US-NJ", "sports_event_contracts", T0).status, "SUSPENDED");
    assert.equal(policyInForce(rows, "US-NJ", "sports_event_contracts", at(61)).status, "ALLOWED");
    const lapsed = [
      policy({ policyVersion: 1 }),
      policy({ policyVersion: 2, effectiveTo: at(-1) }),
    ];
    assert.equal(policyInForce(lapsed, "US-NJ", "sports_event_contracts", T0).status, "UNREVIEWED");
  });

  void it("an unknown status or method fails closed", () => {
    const odd = policyInForce(
      [policy({ status: "MAYBE", ageAssurance: "vibes" })],
      "US-NJ",
      "sports_event_contracts",
      T0,
    );
    assert.equal(odd.status, "UNREVIEWED");
    assert.equal(odd.ageAssurance, "additional_verification");
  });
});

const VALID: AttestationStanding = attestationStanding([event("confirmed", -10)]);

function location(over: Partial<LocationEvidence> = {}): LocationEvidence {
  return {
    ref: "geo_1",
    userId: "usr_1",
    sessionId: "sess_1",
    jurisdiction: "US-NJ",
    expiresAt: at(5),
    trusted: true,
    ...over,
  };
}

function input(over: Partial<DecisionInput> = {}): DecisionInput {
  return {
    action: "live_trading",
    userId: "usr_1",
    sessionId: "sess_1",
    attestation: VALID,
    location: location(),
    policies: [policy()],
    product: "sports_event_contracts",
    verification: { status: "NOT_STARTED", ref: null },
    now: T0,
    ...over,
  };
}

void describe("eligibility decision", () => {
  void it("allows live trading only when every gate passes", () => {
    const decision = decideEligibility(input());
    assert.equal(decision.allowed, true);
    assert.equal(decision.reasonCode, "OK");
    assert.equal(decision.jurisdiction, "US-NJ");
    assert.equal(decision.policyVersion, 1);
    assert.equal(decision.geolocationRef, "geo_1");
  });

  void it("denies every tier without a valid attestation", () => {
    const cases = [
      [[], "AGE_ATTESTATION_MISSING"],
      [[event("declined", 0)], "AGE_ATTESTATION_DECLINED"],
      [[event("confirmed", 0, { attestationVersion: "old" })], "AGE_ATTESTATION_OUTDATED"],
      [[event("underage", 0)], "AGE_UNDERAGE"],
      [[event("confirmed", 0), event("invalidated", 1)], "AGE_ATTESTATION_INVALIDATED"],
    ] as const;
    for (const [events, reason] of cases) {
      for (const action of ["research", "paper_trading", "live_trading"] as const) {
        const decision = decideEligibility(
          input({ action, attestation: attestationStanding(events) }),
        );
        assert.equal(decision.allowed, false);
        assert.equal(decision.reasonCode, reason);
      }
    }
  });

  void it("research and paper trading need the attestation, not a location", () => {
    for (const action of ["research", "paper_trading"] as const) {
      const decision = decideEligibility(input({ action, location: null, policies: [] }));
      assert.equal(decision.allowed, true);
    }
  });

  void it("denies live trading on any location failure", () => {
    const cases: [Partial<DecisionInput>, string][] = [
      [{ location: null }, "LOCATION_UNAVAILABLE"],
      [{ location: location({ userId: "usr_2" }) }, "LOCATION_NOT_BOUND"],
      [{ location: location({ sessionId: "sess_2" }) }, "LOCATION_NOT_BOUND"],
      [{ location: location({ expiresAt: at(-1) }) }, "LOCATION_EXPIRED"],
      [{ location: location({ expiresAt: T0 }) }, "LOCATION_EXPIRED"],
      [{ location: location({ trusted: false }) }, "LOCATION_UNTRUSTED"],
      [{ location: location({ jurisdiction: "CA-ON" }) }, "JURISDICTION_UNSUPPORTED"],
      [{ location: location({ jurisdiction: "" }) }, "JURISDICTION_UNSUPPORTED"],
    ];
    for (const [over, reason] of cases) {
      const decision = decideEligibility(input(over));
      assert.equal(decision.allowed, false, reason);
      assert.equal(decision.reasonCode, reason);
    }
  });

  void it("only ALLOWED permits live trading", () => {
    const cases = [
      [[], "JURISDICTION_UNREVIEWED"],
      [[policy({ status: "UNREVIEWED" })], "JURISDICTION_UNREVIEWED"],
      [[policy({ status: "RESTRICTED" })], "JURISDICTION_RESTRICTED"],
      [[policy({ status: "SUSPENDED" })], "JURISDICTION_SUSPENDED"],
    ] as const;
    for (const [policies, reason] of cases) {
      const decision = decideEligibility(input({ policies }));
      assert.equal(decision.allowed, false);
      assert.equal(decision.reasonCode, reason);
    }
  });

  void it("travel to another jurisdiction is decided by where the user is now", () => {
    const decision = decideEligibility(input({ location: location({ jurisdiction: "US-NY" }) }));
    assert.equal(decision.reasonCode, "JURISDICTION_UNREVIEWED");
    assert.equal(decision.jurisdiction, "US-NY");
  });

  void it("a policy revoked after an order was created blocks its execution", () => {
    const policies = [
      policy(),
      policy({ policyVersion: 2, status: "SUSPENDED", effectiveFrom: at(1) }),
    ];
    assert.equal(decideEligibility(input({ policies, now: T0 })).allowed, true);
    assert.equal(
      decideEligibility(input({ policies, now: at(2) })).reasonCode,
      "JURISDICTION_SUSPENDED",
    );
  });

  void it("a higher minimum age needs a declaration at that age", () => {
    const policies = [policy({ minAge: 21 })];
    assert.equal(decideEligibility(input({ policies })).reasonCode, "AGE_THRESHOLD_NOT_MET");
    const at21 = attestationStanding([event("confirmed", 0, { ageThreshold: 21 })]);
    assert.equal(decideEligibility(input({ policies, attestation: at21 })).allowed, true);
  });

  void it("self-attestation policies ask for nothing more; others block until the check passes", () => {
    assert.equal(decideEligibility(input()).allowed, true, "no extra check under self-attestation");
    const policies = [policy({ ageAssurance: "additional_verification" })];
    for (const status of [
      "NOT_REQUIRED",
      "NOT_STARTED",
      "PENDING",
      "FAILED",
      "EXPIRED",
      "REVIEW_REQUIRED",
    ] as const) {
      const decision = decideEligibility(
        input({ policies, verification: { status, ref: "chk_1" } }),
      );
      assert.equal(decision.allowed, false, status);
      assert.equal(decision.reasonCode, "VERIFICATION_INCOMPLETE");
    }
    const passed = decideEligibility(
      input({ policies, verification: { status: "PASSED", ref: "chk_1" } }),
    );
    assert.equal(passed.allowed, true);
    assert.equal(passed.verificationRef, "chk_1");
  });

  void it("maps reasons to the spec's messages", () => {
    assert.equal(messageFor("OK"), null);
    assert.equal(messageFor("AGE_UNDERAGE"), MESSAGES.age);
    assert.equal(messageFor("LOCATION_UNAVAILABLE"), MESSAGES.location);
    assert.equal(messageFor("JURISDICTION_RESTRICTED"), MESSAGES.jurisdiction);
    assert.equal(
      MESSAGES.jurisdiction,
      "Live trading is unavailable in your current jurisdiction. Research and simulated trading may be available.",
    );
    assert.equal(
      MESSAGES.location,
      "We could not verify your location. Live trading is unavailable until verification succeeds.",
    );
    assert.equal(MESSAGES.age, "You do not meet the eligibility requirements for this service.");
  });
});

function deps(over: Partial<EligibilityDeps> = {}): {
  deps: EligibilityDeps;
  recorded: DecisionRecord[];
} {
  const recorded: DecisionRecord[] = [];
  return {
    recorded,
    deps: {
      reads: {
        attestationEvents: () => Promise.resolve([event("confirmed", -10)]),
        policies: () => Promise.resolve([policy()]),
      },
      sources: noSources,
      record: (row) => {
        recorded.push(row);
        return Promise.resolve();
      },
      ...over,
    },
  };
}

void describe("eligibility service", () => {
  void it("with no provider, live trading is denied and the denial is recorded", async () => {
    const { deps: d, recorded } = deps();
    const out = await evaluateEligibility(d, {
      userId: "usr_1",
      action: "live_trading",
      correlationId: "corr_1",
      now: T0,
    });
    assert.equal(out.decision.allowed, false);
    assert.equal(out.decision.reasonCode, "LOCATION_UNAVAILABLE");
    assert.equal(recorded.length, 1);
    assert.deepEqual(
      { ...recorded[0] },
      {
        userId: "usr_1",
        action: "live_trading",
        allowed: false,
        reasonCode: "LOCATION_UNAVAILABLE",
        ageThreshold: 18,
        attestationVersion: AGE_ATTESTATION_VERSION,
        termsVersion: "2026-10-02",
        privacyVersion: "2026-10-02",
        jurisdiction: null,
        policyVersion: null,
        geolocationRef: null,
        verificationRef: null,
        correlationId: "corr_1",
      },
    );
  });

  void it("a provider outage is a denial, not an error", async () => {
    const { deps: d } = deps({
      sources: {
        location: () => Promise.reject(new Error("provider down")),
        verification: () => Promise.reject(new Error("provider down")),
      },
    });
    const out = await evaluateEligibility(d, {
      userId: "usr_1",
      action: "live_trading",
      correlationId: "corr_2",
      now: T0,
    });
    assert.equal(out.decision.reasonCode, "LOCATION_UNAVAILABLE");
  });

  void it("allows and records when a provider supplies valid evidence", async () => {
    const { deps: d, recorded } = deps({
      sources: { ...noSources, location: () => Promise.resolve(location({ sessionId: null })) },
    });
    const out = await evaluateEligibility(d, {
      userId: "usr_1",
      action: "live_trading",
      correlationId: "corr_3",
      now: T0,
    });
    assert.equal(out.decision.allowed, true);
    assert.equal(recorded[0]?.jurisdiction, "US-NJ");
    assert.equal(recorded[0]?.geolocationRef, "geo_1");
  });

  void it("if the decision cannot be recorded, there is no decision", async () => {
    const { deps: d } = deps({ record: () => Promise.reject(new Error("audit log down")) });
    await assert.rejects(
      evaluateEligibility(d, { userId: "usr_1", action: "research", correlationId: "corr_4" }),
    );
  });

  void it("the status read covers every tier and records nothing", async () => {
    const { deps: d, recorded } = deps();
    const status = await eligibilityStatus(d, "usr_1", { now: T0 });
    assert.equal(status.attestation.state, "valid");
    assert.equal(status.access.research.allowed, true);
    assert.equal(status.access.paper_trading.allowed, true);
    assert.equal(status.access.live_trading.allowed, false);
    assert.equal(recorded.length, 0);
  });
});
