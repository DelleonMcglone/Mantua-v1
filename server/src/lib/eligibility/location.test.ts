import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { AGE_ATTESTATION_VERSION } from "./attestation.ts";
import {
  ACTIVE_LOCATION_PROVIDER,
  denyAllProvider,
  locationSource,
  toEvidence,
  type LocationProvider,
  type LocationRequest,
  type LocationSettings,
  type LocationSignals,
  type ProviderReport,
} from "./location.ts";
import { evaluateEligibility, noSources, type DecisionRecord } from "./service.ts";

/**
 * Age gating spec, section 4 — the provider interface and its deny-all
 * default: no provider means no evidence; and a provider's report becomes
 * usable evidence only when it is for this user and session, fresh,
 * precise and unflagged.
 */
const T0 = new Date("2026-12-23T12:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

const CLEAN: LocationSignals = {
  vpn: false,
  proxy: false,
  tor: false,
  remoteDesktop: false,
  emulator: false,
  spoofed: false,
  tampered: false,
  conflicting: false,
  borderAmbiguous: false,
};
const SETTINGS: LocationSettings = {
  maxLifetimeMs: 60_000,
  maxAgeMs: 30_000,
  maxAccuracyMeters: 500,
  timeoutMs: 50,
};
const REQUEST: LocationRequest = { userId: "usr_1", sessionId: "sess_1", clientPayload: null };

type Verified = Extract<ProviderReport, { ok: true }>;
function report(over: Partial<Verified> = {}): Verified {
  return {
    ok: true,
    ref: "geo_1",
    userId: "usr_1",
    sessionId: "sess_1",
    jurisdiction: "US-NJ",
    verifiedAt: at(-5),
    expiresAt: at(600),
    accuracyMeters: 20,
    signals: CLEAN,
    ...over,
  };
}
const fixed = (r: ProviderReport): LocationProvider => ({
  name: "test",
  verify: () => Promise.resolve(r),
});

void describe("deny-all default", () => {
  void it("is the provider in force, and never verifies anyone", async () => {
    assert.equal(ACTIVE_LOCATION_PROVIDER, denyAllProvider);
    assert.deepEqual(await denyAllProvider.verify(REQUEST), { ok: false, reason: "NO_PROVIDER" });
    assert.equal(await locationSource()("usr_1", "sess_1"), null);
  });

  void it("so a fully attested user in an ALLOWED jurisdiction is still denied live trading", async () => {
    const recorded: DecisionRecord[] = [];
    const out = await evaluateEligibility(
      {
        reads: {
          attestationEvents: () =>
            Promise.resolve([
              {
                kind: "confirmed",
                ageThreshold: 18,
                attestationVersion: AGE_ATTESTATION_VERSION,
                termsVersion: "2026-10-02",
                privacyVersion: "2026-10-02",
                createdAt: at(-600),
              },
            ]),
          policies: () =>
            Promise.resolve(
              ["US-NJ", "US-NY", "US-CA"].map((jurisdiction, i) => ({
                policyVersion: i + 1,
                jurisdiction,
                product: "sports_event_contracts",
                status: "ALLOWED",
                minAge: 18,
                ageAssurance: "self_attestation",
                effectiveFrom: at(-3600),
                effectiveTo: null,
              })),
            ),
        },
        sources: { ...noSources, location: locationSource() },
        record: (row) => {
          recorded.push(row);
          return Promise.resolve();
        },
      },
      {
        userId: "usr_1",
        sessionId: "sess_1",
        action: "live_trading",
        correlationId: "c1",
        now: T0,
      },
    );
    assert.equal(out.decision.allowed, false);
    assert.equal(out.decision.reasonCode, "LOCATION_UNAVAILABLE");
    assert.equal(recorded[0]?.reasonCode, "LOCATION_UNAVAILABLE");
  });
});

void describe("provider report to evidence", () => {
  void it("a clean, fresh report for this user and session is trusted evidence", () => {
    const evidence = toEvidence(report(), REQUEST, T0, SETTINGS);
    assert.deepEqual(evidence, {
      ref: "geo_1",
      userId: "usr_1",
      sessionId: "sess_1",
      jurisdiction: "US-NJ",
      expiresAt: at(55),
      trusted: true,
    });
  });

  void it("the lifetime is the shorter of the provider's and ours", () => {
    assert.deepEqual(toEvidence(report(), REQUEST, T0, SETTINGS)?.expiresAt, at(55));
    const short = toEvidence(report({ expiresAt: at(10) }), REQUEST, T0, SETTINGS);
    assert.deepEqual(short?.expiresAt, at(10));
  });

  void it("a refusal of any kind is no evidence", () => {
    for (const reason of [
      "NO_PROVIDER",
      "PERMISSION_DENIED",
      "LOCATION_UNDETERMINED",
      "PROVIDER_UNAVAILABLE",
      "INVALID_PAYLOAD",
    ] as const) {
      assert.equal(toEvidence({ ok: false, reason }, REQUEST, T0, SETTINGS), null);
    }
  });

  void it("a report for another account or session, or with no session, is no evidence", () => {
    assert.equal(toEvidence(report({ userId: "usr_2" }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ sessionId: "sess_2" }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ sessionId: null }), REQUEST, T0, SETTINGS), null);
    const noSession = { ...REQUEST, sessionId: null };
    assert.equal(toEvidence(report({ sessionId: null }), noSession, T0, SETTINGS), null);
  });

  void it("a stale, future-dated or malformed report is no evidence", () => {
    assert.equal(toEvidence(report({ verifiedAt: at(-31) }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ verifiedAt: at(60) }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ verifiedAt: new Date(NaN) }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ expiresAt: new Date(NaN) }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ ref: " " }), REQUEST, T0, SETTINGS), null);
    assert.equal(toEvidence(report({ jurisdiction: "" }), REQUEST, T0, SETTINGS), null);
  });

  void it("every fraud signal, alone, makes the evidence untrusted", () => {
    for (const signal of Object.keys(CLEAN) as (keyof LocationSignals)[]) {
      const evidence = toEvidence(
        report({ signals: { ...CLEAN, [signal]: true } }),
        REQUEST,
        T0,
        SETTINGS,
      );
      assert.equal(evidence?.trusted, false, signal);
      assert.equal(evidence.ref, "geo_1", "the reference is kept for the audit record");
    }
  });

  void it("a signal that is missing or not a plain false is treated as detected", () => {
    const { vpn: _vpn, ...missing } = CLEAN;
    const odd = [missing, { ...CLEAN, vpn: null }, { ...CLEAN, tor: "no" }] as unknown[];
    for (const signals of odd) {
      const evidence = toEvidence(
        report({ signals: signals as LocationSignals }),
        REQUEST,
        T0,
        SETTINGS,
      );
      assert.equal(evidence?.trusted, false);
    }
  });

  void it("a fix too coarse to place the user is untrusted", () => {
    for (const accuracyMeters of [501, -1, NaN, Infinity]) {
      assert.equal(toEvidence(report({ accuracyMeters }), REQUEST, T0, SETTINGS)?.trusted, false);
    }
    assert.equal(toEvidence(report({ accuracyMeters: 500 }), REQUEST, T0, SETTINGS)?.trusted, true);
  });
});

void describe("location source", () => {
  const options = { settings: SETTINGS, now: () => T0 };

  void it("passes a provider's good report through as evidence", async () => {
    const evidence = await locationSource(fixed(report()), options)("usr_1", "sess_1");
    assert.equal(evidence?.trusted, true);
    assert.equal(evidence.jurisdiction, "US-NJ");
  });

  void it("a provider that throws, rejects or hangs is an outage: no evidence, and the reason is reported", async () => {
    const failures: string[] = [];
    const onFailure = (reason: string) => failures.push(reason);
    const broken: LocationProvider[] = [
      { name: "rejects", verify: () => Promise.reject(new Error("down")) },
      {
        name: "throws",
        verify: () => {
          throw new Error("bug");
        },
      },
      { name: "hangs", verify: () => new Promise<ProviderReport>(() => undefined) },
    ];
    for (const provider of broken) {
      const evidence = await locationSource(provider, { ...options, onFailure })("usr_1", "sess_1");
      assert.equal(evidence, null, provider.name);
    }
    assert.deepEqual(failures, [
      "PROVIDER_UNAVAILABLE",
      "PROVIDER_UNAVAILABLE",
      "PROVIDER_UNAVAILABLE",
    ]);
  });

  void it("reports a refusal and a rejected report, never a location", async () => {
    const seen: unknown[][] = [];
    const onFailure = (...args: unknown[]) => seen.push(args);
    await locationSource(fixed({ ok: false, reason: "PERMISSION_DENIED" }), {
      ...options,
      onFailure,
    })("usr_1", "sess_1");
    await locationSource(fixed(report({ userId: "usr_2" })), { ...options, onFailure })(
      "usr_1",
      "sess_1",
    );
    assert.deepEqual(seen, [
      ["PERMISSION_DENIED", "test"],
      ["REJECTED_REPORT", "test"],
    ]);
  });

  void it("hands the provider the client payload and nothing invented", async () => {
    const asked: LocationRequest[] = [];
    const provider: LocationProvider = {
      name: "spy",
      verify: (request) => {
        asked.push(request);
        return Promise.resolve({ ok: false, reason: "INVALID_PAYLOAD" });
      },
    };
    await locationSource(provider, options)("usr_1", "sess_1");
    await locationSource(provider, { ...options, clientPayload: () => "opaque" })("usr_1", null);
    assert.deepEqual(asked, [
      { userId: "usr_1", sessionId: "sess_1", clientPayload: null },
      { userId: "usr_1", sessionId: null, clientPayload: "opaque" },
    ]);
  });
});
