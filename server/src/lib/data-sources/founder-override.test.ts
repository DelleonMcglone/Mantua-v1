/** D-205: the founder's overrides open three sources to the model, behind one switch, and nothing else. */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { RECORDED_USES, founderOverridesOn, isAuthorized, permissionFor, trialProducts } =
  await import("./rights-registry.ts");
const { deniedSources } = await import("../inference-gate/gate.ts");

const THREE = ["espn-site-api", "kalshi", "sportradar-nfl"];
const on = () => (process.env["FOUNDER_SOURCE_OVERRIDES"] = "1");
afterEach(() => {
  delete process.env["FOUNDER_SOURCE_OVERRIDES"];
});

void test("the switch: only the exact value 1", () => {
  assert.equal(founderOverridesOn(undefined), false);
  for (const v of ["", "0", "true", "on", " 1", "1 "]) assert.equal(founderOverridesOn(v), false);
  assert.equal(founderOverridesOn("1"), true);
});

void test("the overrides are these three, for the model alone, and each keeps its clause", () => {
  const with_ = RECORDED_USES.filter((u) => u.override !== undefined);
  assert.deepEqual(with_.map((u) => u.source).sort(), THREE);
  for (const u of with_) {
    assert.equal(u.category, "external_inference");
    assert.equal(u.destination, "anthropic");
    assert.equal(u.permission, "prohibited", "the terms are still recorded as read");
    assert.match(u.evidence ?? "", /Terms|Agreement/);
    assert.match(u.override ?? "", /D-205/);
  }
});

void test("off: the providers' terms as read", () => {
  for (const s of THREE)
    assert.equal(permissionFor(s, "external_inference", "anthropic"), "prohibited");
  assert.deepEqual(deniedSources("get_player_injury_status", "anthropic"), [
    "espn-site-api",
    "sportradar-nfl",
  ]);
  assert.deepEqual(deniedSources("mantua_compare_platforms", "anthropic"), [
    "espn-site-api",
    "kalshi",
  ]);
});

void test("on: the three reach the model, and nothing else changes", () => {
  on();
  for (const s of THREE) assert.equal(isAuthorized(s, "external_inference", "anthropic"), true);
  assert.deepEqual(deniedSources("get_player_injury_status", "anthropic"), []);
  assert.deepEqual(deniedSources("mantua_compare_platforms", "anthropic"), []);
  // Another destination, and every other use, are as they were.
  assert.equal(isAuthorized("espn-site-api", "external_inference", "another-provider"), false);
  assert.equal(permissionFor("espn-site-api", "model_training"), "prohibited");
  assert.equal(permissionFor("espn-site-api", "evaluation"), "prohibited");
  assert.equal(permissionFor("sportradar-nfl", "settlement"), "unverified");
  assert.equal(permissionFor("kalshi", "ingest_store"), "prohibited");
  // Sources nobody decided on, and the trial products, stay closed.
  assert.deepEqual(deniedSources("mantua_social_posts", "anthropic"), ["x-api", "reddit-api"]);
  assert.equal(permissionFor("no-such-source", "external_inference", "anthropic"), "unverified");
  for (const p of trialProducts)
    assert.equal(permissionFor(p.source, "external_inference", "anthropic"), "prohibited");
  assert.deepEqual(deniedSources("no_such_tool", "anthropic"), ["unclassified"]);
});
