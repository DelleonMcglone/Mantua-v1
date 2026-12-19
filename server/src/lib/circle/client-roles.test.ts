import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { circleRoleCredentialIssues, type Env } from "../../env.ts";
import { circleCredentialsFor } from "./client.ts";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
type Creds = Record<
  | "CIRCLE_API_KEY"
  | "CIRCLE_ENTITY_SECRET"
  | "CIRCLE_SEEDER_API_KEY"
  | "CIRCLE_SEEDER_ENTITY_SECRET"
  | "CIRCLE_RESOLUTION_API_KEY"
  | "CIRCLE_RESOLUTION_ENTITY_SECRET",
  string | undefined
>;
const none: Creds = {
  CIRCLE_API_KEY: undefined,
  CIRCLE_ENTITY_SECRET: undefined,
  CIRCLE_SEEDER_API_KEY: undefined,
  CIRCLE_SEEDER_ENTITY_SECRET: undefined,
  CIRCLE_RESOLUTION_API_KEY: undefined,
  CIRCLE_RESOLUTION_ENTITY_SECRET: undefined,
};
const shared: Creds = { ...none, CIRCLE_API_KEY: "k-shared", CIRCLE_ENTITY_SECRET: A };
const split: Creds = {
  ...shared,
  CIRCLE_SEEDER_API_KEY: "k-seeder",
  CIRCLE_SEEDER_ENTITY_SECRET: B,
  CIRCLE_RESOLUTION_API_KEY: "k-resolution",
  CIRCLE_RESOLUTION_ENTITY_SECRET: C,
};
const issues = (e: Creds) => circleRoleCredentialIssues(e as unknown as Env);

void describe("Circle credentials per role (review F-18, D-192.2)", () => {
  void it("no credential at all gives no client for any role", () => {
    assert.equal(circleCredentialsFor("customer", none), null);
    assert.equal(circleCredentialsFor("seeder", none), null);
    assert.equal(circleCredentialsFor("resolution", none), null);
  });

  void it("until a role has its own pair it uses the shared one, and says so", () => {
    for (const role of ["customer", "seeder", "resolution"] as const) {
      assert.deepEqual(circleCredentialsFor(role, shared), {
        apiKey: "k-shared",
        entitySecret: A,
        isolated: false,
      });
    }
  });

  void it("each role uses its own pair once set; customers never get a role's pair", () => {
    assert.deepEqual(circleCredentialsFor("seeder", split), {
      apiKey: "k-seeder",
      entitySecret: B,
      isolated: true,
    });
    assert.deepEqual(circleCredentialsFor("resolution", split), {
      apiKey: "k-resolution",
      entitySecret: C,
      isolated: true,
    });
    assert.deepEqual(circleCredentialsFor("customer", split), {
      apiKey: "k-shared",
      entitySecret: A,
      isolated: false,
    });
  });

  void it("a role pair works without any shared credential", () => {
    const only = { ...none, CIRCLE_SEEDER_API_KEY: "k-seeder", CIRCLE_SEEDER_ENTITY_SECRET: B };
    assert.equal(circleCredentialsFor("seeder", only)?.isolated, true);
    assert.equal(circleCredentialsFor("customer", only), null);
    assert.equal(circleCredentialsFor("resolution", only), null);
  });

  void it("half a role pair falls back to the shared one and is reported", () => {
    const half = { ...shared, CIRCLE_SEEDER_API_KEY: "k-seeder" };
    assert.equal(circleCredentialsFor("seeder", half)?.isolated, false);
    assert.deepEqual(issues(half), [
      "CIRCLE_SEEDER_API_KEY and CIRCLE_SEEDER_ENTITY_SECRET must be set together.",
    ]);
  });

  void it("clean configurations raise nothing", () => {
    assert.deepEqual(issues(none), []);
    assert.deepEqual(issues(shared), []);
    assert.deepEqual(issues(split), []);
  });

  void it("one entity secret in two roles is refused, whatever its letter case", () => {
    const same = { ...split, CIRCLE_SEEDER_ENTITY_SECRET: A.toUpperCase() };
    assert.equal(issues(same).length, 1);
    assert.match(issues(same)[0] ?? "", /CIRCLE_ENTITY_SECRET and CIRCLE_SEEDER_ENTITY_SECRET/);
    const sameRoles = { ...split, CIRCLE_RESOLUTION_ENTITY_SECRET: B };
    assert.match(
      issues(sameRoles)[0] ?? "",
      /CIRCLE_SEEDER_ENTITY_SECRET and CIRCLE_RESOLUTION_ENTITY_SECRET/,
    );
  });

  void it("one API key in two roles is refused", () => {
    const sameKey = { ...split, CIRCLE_RESOLUTION_API_KEY: "k-seeder" };
    assert.deepEqual(issues(sameKey), [
      "CIRCLE_SEEDER_API_KEY and CIRCLE_RESOLUTION_API_KEY are the same value (review F-18).",
    ]);
  });
});
