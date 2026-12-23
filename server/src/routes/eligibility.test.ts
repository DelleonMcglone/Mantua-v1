import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
process.env.MANTUA_OPS_KEY ??= "test-ops-key-0123456789abcdef0123456789abcdef";

const { createEligibilityRouter } = await import("./eligibility.ts");
const { createOpsEligibilityRouter } = await import("./ops-eligibility.ts");
const { AGE_ATTESTATION_VERSION } = await import("../lib/eligibility/attestation.ts");
const { eligibilityStatus, noSources } = await import("../lib/eligibility/service.ts");
const { PRIVACY_VERSION, TERMS_VERSION } = await import("../lib/legal.ts");
type AttestationEvent = import("../lib/eligibility/attestation.ts").AttestationEvent;
type DecisionRecord = import("../lib/eligibility/service.ts").DecisionRecord;
type NewAttestationEvent = import("../lib/eligibility/store.ts").NewAttestationEvent;
type NewPolicy = import("../lib/eligibility/store.ts").NewPolicy;
type PolicyRow = import("../db/schema/eligibility.ts").JurisdictionPolicyRow;

/**
 * Age gating spec, section 9 — the real routers over an in-memory store:
 * the attestation cannot be recorded without both confirmations and the
 * current versions, a direct request cannot skip that, an under-age
 * disclosure sticks, and a jurisdiction is UNREVIEWED until an operator
 * records a reviewed change.
 */
const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

interface World {
  origin: string;
  events: AttestationEvent[];
  decisions: DecisionRecord[];
  policies: PolicyRow[];
  acceptances: string[];
}

function serve(authed = true): Promise<World> {
  const events: AttestationEvent[] = [];
  const decisions: DecisionRecord[] = [];
  const policies: PolicyRow[] = [];
  const acceptances: string[] = [];
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 23, 12, 0, tick++));
  const push = (event: NewAttestationEvent) => {
    events.push({
      kind: event.kind,
      ageThreshold: event.ageThreshold ?? null,
      attestationVersion: event.attestationVersion ?? null,
      termsVersion: event.termsVersion ?? null,
      privacyVersion: event.privacyVersion ?? null,
      createdAt: stamp(),
    });
    return Promise.resolve();
  };
  const reads = {
    attestationEvents: () => Promise.resolve(events),
    policies: () => Promise.resolve(policies),
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (authed) req.privyUserId = "did:privy:test-user";
    next();
  });
  app.use(
    createEligibilityRouter({
      ensureUser: () => Promise.resolve("usr_1"),
      status: (userId) => eligibilityStatus({ reads, sources: noSources }, userId),
      events: () => Promise.resolve(events),
      recordEvent: push,
      recordConfirmed: (event) => {
        acceptances.push(`terms@${event.termsVersion}`, `privacy@${event.privacyVersion}`);
        return push({ ...event, kind: "confirmed", source: "user" });
      },
      recordDecision: (row) => {
        decisions.push(row);
        return Promise.resolve();
      },
    }),
  );
  app.use(
    createOpsEligibilityRouter({
      policies: () => Promise.resolve(policies),
      recordPolicy: (policy: NewPolicy) => {
        const row = {
          ...policy,
          id: `pol_${String(policies.length + 1)}`,
          policyVersion: policies.length + 1,
          createdAt: stamp(),
        } as PolicyRow;
        policies.push(row);
        return Promise.resolve(row);
      },
      userId: (privyUserId) =>
        Promise.resolve(privyUserId === "did:privy:test-user" ? "usr_1" : null),
      recordEvent: push,
      audit: () => Promise.resolve(),
    }),
  );
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      servers.push(server);
      const addr = server.address();
      if (addr === null || typeof addr === "string") throw new Error("no ephemeral port");
      resolve({
        origin: `http://127.0.0.1:${String(addr.port)}`,
        events,
        decisions,
        policies,
        acceptances,
      });
    });
  });
}

const CURRENT = {
  ageConfirmed: true,
  termsAccepted: true,
  ageThreshold: 18,
  attestationVersion: AGE_ATTESTATION_VERSION,
  termsVersion: TERMS_VERSION,
  privacyVersion: PRIVACY_VERSION,
};

function post(origin: string, path: string, body: unknown, key?: string) {
  return fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(key === undefined ? {} : { authorization: `Bearer ${key}` }),
    },
    body: JSON.stringify(body),
  });
}

interface StatusBody {
  attestation: { state: string };
  required: { ageThreshold: number; attestationVersion: string };
  access: Record<string, { allowed: boolean; reasonCode: string; message: string | null }>;
}
const status = async (origin: string) =>
  (await (await fetch(`${origin}/api/eligibility`)).json()) as StatusBody;

const OPS_KEY = process.env.MANTUA_OPS_KEY;

void describe("age attestation route", () => {
  void it("anonymous requests are refused", async () => {
    const { origin } = await serve(false);
    assert.equal((await fetch(`${origin}/api/eligibility`)).status, 401);
    assert.equal((await post(origin, "/api/eligibility/age-attestation", CURRENT)).status, 401);
  });

  void it("a new account has no access until it attests, then research and paper open and live stays closed", async () => {
    const world = await serve();
    const before = await status(world.origin);
    assert.equal(before.attestation.state, "missing");
    assert.equal(before.required.ageThreshold, 18);
    for (const tier of ["research", "paperTrading", "liveTrading"]) {
      assert.equal(before.access[tier].allowed, false);
      assert.equal(before.access[tier].reasonCode, "AGE_ATTESTATION_MISSING");
    }

    const res = await post(world.origin, "/api/eligibility/age-attestation", CURRENT);
    assert.equal(res.status, 201);
    assert.deepEqual(world.acceptances, [`terms@${TERMS_VERSION}`, `privacy@${PRIVACY_VERSION}`]);
    assert.equal(world.decisions.at(-1)?.action, "registration");
    assert.equal(world.decisions.at(-1)?.allowed, true);
    assert.equal(world.decisions.at(-1)?.ageThreshold, 18);

    const afterwards = await status(world.origin);
    assert.equal(afterwards.attestation.state, "valid");
    assert.equal(afterwards.access["research"].allowed, true);
    assert.equal(afterwards.access["paperTrading"].allowed, true);
    assert.equal(afterwards.access["liveTrading"].allowed, false);
    assert.equal(afterwards.access["liveTrading"].reasonCode, "LOCATION_UNAVAILABLE");
    assert.equal(
      afterwards.access["liveTrading"].message,
      "We could not verify your location. Live trading is unavailable until verification succeeds.",
    );
  });

  void it("a direct request cannot skip either confirmation", async () => {
    const world = await serve();
    const url = "/api/eligibility/age-attestation";
    assert.equal((await post(world.origin, url, {})).status, 400);
    assert.equal((await post(world.origin, url, { ...CURRENT, ageConfirmed: "yes" })).status, 400);
    assert.equal((await post(world.origin, url, { ...CURRENT, ageThreshold: 17 })).status, 400);
    const { ageConfirmed: _a, ...noAge } = CURRENT;
    assert.equal((await post(world.origin, url, noAge)).status, 400);
    assert.equal((await post(world.origin, url, { ...CURRENT, termsAccepted: false })).status, 400);
    assert.equal(world.events.length, 0, "nothing recorded as confirmed");
    assert.equal((await status(world.origin)).attestation.state, "missing");
  });

  void it("a refusal is recorded and refused, and does not stop a later confirmation", async () => {
    const world = await serve();
    const url = "/api/eligibility/age-attestation";
    const declined = await post(world.origin, url, { ...CURRENT, ageConfirmed: false });
    assert.equal(declined.status, 403);
    assert.equal(
      ((await declined.json()) as { error: string }).error,
      "You do not meet the eligibility requirements for this service.",
    );
    assert.equal((await status(world.origin)).attestation.state, "declined");
    assert.equal(world.decisions.at(-1)?.reasonCode, "AGE_ATTESTATION_DECLINED");
    assert.equal((await post(world.origin, url, CURRENT)).status, 201);
  });

  void it("an outdated page cannot record consent to text the user never saw", async () => {
    const world = await serve();
    const url = "/api/eligibility/age-attestation";
    for (const stale of [
      { attestationVersion: "2020-01-01" },
      { termsVersion: "2020-01-01" },
      { privacyVersion: "2020-01-01" },
    ]) {
      assert.equal((await post(world.origin, url, { ...CURRENT, ...stale })).status, 409);
    }
    assert.equal(world.events.length, 0);
  });

  void it("an under-age disclosure blocks the account; confirming again does not undo it; a review can", async () => {
    const world = await serve();
    const url = "/api/eligibility/age-attestation";
    const disclosed = await post(world.origin, url, {
      ...CURRENT,
      ageConfirmed: false,
      underage: true,
    });
    assert.equal(disclosed.status, 403);
    assert.equal((await status(world.origin)).attestation.state, "underage");

    const retry = await post(world.origin, url, CURRENT);
    assert.equal(retry.status, 403);
    assert.equal(world.events.filter((e) => e.kind === "confirmed").length, 0);
    assert.equal(world.decisions.at(-1)?.reasonCode, "AGE_UNDERAGE");
    const blocked = await status(world.origin);
    assert.equal(blocked.access["paperTrading"].allowed, false);
    assert.equal(
      blocked.access["research"].message,
      "You do not meet the eligibility requirements for this service.",
    );

    const review = {
      privyUserId: "did:privy:test-user",
      reviewer: "counsel@example.test",
      note: "mis-tap, confirmed by support",
    };
    const cleared = await post(
      world.origin,
      "/api/ops/eligibility/attestation-review",
      { ...review, action: "clear" },
      OPS_KEY,
    );
    assert.equal(cleared.status, 201);
    assert.equal(
      (await status(world.origin)).attestation.state,
      "missing",
      "cleared, but not attested",
    );
    assert.equal((await post(world.origin, url, CURRENT)).status, 201);
    assert.equal((await status(world.origin)).attestation.state, "valid");
  });

  void it("a review can withdraw a declaration, and the user cannot restore it", async () => {
    const world = await serve();
    const url = "/api/eligibility/age-attestation";
    assert.equal((await post(world.origin, url, CURRENT)).status, 201);
    const review = {
      privyUserId: "did:privy:test-user",
      reviewer: "counsel@example.test",
      note: "credible report",
    };
    assert.equal(
      (
        await post(
          world.origin,
          "/api/ops/eligibility/attestation-review",
          { ...review, action: "invalidate" },
          OPS_KEY,
        )
      ).status,
      201,
    );
    assert.equal((await status(world.origin)).attestation.state, "invalidated");
    assert.equal((await post(world.origin, url, CURRENT)).status, 403);
    assert.equal((await status(world.origin)).attestation.state, "invalidated");
  });
});

interface JurisdictionList {
  jurisdictions: { jurisdiction: string; status: string; policyVersion: number | null }[];
}

void describe("jurisdiction policy route", () => {
  void it("needs the operator key", async () => {
    const { origin } = await serve();
    assert.notEqual((await fetch(`${origin}/api/ops/eligibility/jurisdictions`)).status, 200);
    assert.notEqual(
      (await post(origin, "/api/ops/eligibility/jurisdictions", {}, "wrong")).status,
      201,
    );
    const review = {
      privyUserId: "did:privy:test-user",
      reviewer: "x",
      note: "y",
      action: "clear",
    };
    assert.notEqual(
      (await post(origin, "/api/ops/eligibility/attestation-review", review)).status,
      201,
    );
  });

  void it("lists 56 jurisdictions, all UNREVIEWED before any change", async () => {
    const { origin } = await serve();
    const res = await fetch(`${origin}/api/ops/eligibility/jurisdictions`, {
      headers: { authorization: `Bearer ${OPS_KEY}` },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as JurisdictionList;
    assert.equal(body.jurisdictions.length, 56);
    assert.ok(
      body.jurisdictions.every((j) => j.status === "UNREVIEWED" && j.policyVersion === null),
    );
  });

  void it("ALLOWED needs a reviewer, legal basis, evidence and a review date; each change is a new version", async () => {
    const world = await serve();
    const url = "/api/ops/eligibility/jurisdictions";
    const base = { jurisdiction: "US-NJ", status: "ALLOWED", reviewer: "counsel@example.test" };
    assert.equal((await post(world.origin, url, base, OPS_KEY)).status, 400);
    assert.equal((await post(world.origin, url, { ...base, reviewer: "" }, OPS_KEY)).status, 400);
    assert.equal(
      (await post(world.origin, url, { ...base, jurisdiction: "CA-ON" }, OPS_KEY)).status,
      400,
    );
    assert.equal((await post(world.origin, url, { ...base, minAge: 16 }, OPS_KEY)).status, 400);
    const full = {
      ...base,
      legalBasis: "memo 12",
      evidence: "doc ref 7",
      nextReviewDate: "2027-03-01",
    };
    assert.equal((await post(world.origin, url, full, OPS_KEY)).status, 201);
    // An emergency suspension needs only the reviewer.
    assert.equal(
      (
        await post(
          world.origin,
          url,
          { jurisdiction: "US-NJ", status: "SUSPENDED", reviewer: "ops" },
          OPS_KEY,
        )
      ).status,
      201,
    );
    assert.deepEqual(
      world.policies.map((p) => [p.policyVersion, p.status]),
      [
        [1, "ALLOWED"],
        [2, "SUSPENDED"],
      ],
    );
    const list = (await (
      await fetch(`${world.origin}${url}`, { headers: { authorization: `Bearer ${OPS_KEY}` } })
    ).json()) as JurisdictionList;
    const nj = list.jurisdictions.find((j) => j.jurisdiction === "US-NJ");
    assert.equal(nj?.status, "SUSPENDED");
    assert.equal(nj.policyVersion, 2);
    assert.equal(list.jurisdictions.filter((j) => j.status !== "UNREVIEWED").length, 1);
  });
});
