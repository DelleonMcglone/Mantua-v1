import test from "node:test";
import assert from "node:assert/strict";
import {
  trialProducts,
  trialProbeAllowed,
  permissionFor,
  USAGE_CATEGORIES,
  benchmarkReview,
} from "./rights-registry.ts";
import { probeTrial } from "./trial-probe.ts";

test("17 exact entitlements with no general usage permissions or commercial aliases", () => {
  assert.equal(new Set(trialProducts.map((p) => p.source)).size, 17);
  assert.equal(new Set(trialProducts.map((p) => p.path)).size, 17);
  for (const product of trialProducts) {
    assert.match(
      product.path,
      /^(?:[a-z0-9-]+(?:\/official)?\/trial\/v\d+\/en\/(?:competitions|league\/hierarchy|sports)|oddscomparison-ust1\/en\/us\/sports)\.json$/,
    );
    for (const use of USAGE_CATEGORIES)
      assert.equal(permissionFor(product.source, use), "prohibited");
    assert.equal(benchmarkReview(product.source, "nfl", "results"), null);
    assert.equal(trialProbeAllowed(product.source, Date.parse("2026-12-22")), false);
    assert.equal(trialProbeAllowed(product.source, Date.parse("2026-12-23")), true);
    assert.equal(trialProbeAllowed(product.source, Date.parse("2027-01-22")), false);
  }
  assert.equal(trialProbeAllowed("sportradar-nfl", Date.parse("2026-12-24")), false);
});

test("one fixed request per product with no returned payload or credential", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24") });
  let calls = 0;
  for (const p of trialProducts) {
    const status = await probeTrial(p.source, "test-only", (url, opts) => {
      calls++;
      assert.equal(url, "https://api.sportradar.com/" + p.path);
      assert.equal(opts?.redirect, "error");
      assert.equal(opts.cache, "no-store");
      const field = p.path.endsWith("sports.json")
        ? "sports"
        : p.path.endsWith("competitions.json")
          ? "competitions"
          : "conferences";
      return Promise.resolve(Response.json({ [field]: [{ example: "never return this" }] }));
    });
    assert.equal(status, "recognized");
  }
  assert.equal(calls, 17);
});

test("rejects expired, missing or unknown credentials and redacts errors", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24") });
  const id = trialProducts[0].source;
  const never = () => assert.fail("unexpected request");
  assert.equal(await probeTrial(id, "", never), "blocked");
  assert.equal(await probeTrial("unknown", "test", never), "blocked");
  for (const [status, expected] of [
    [401, "access-denied"],
    [403, "access-denied"],
    [429, "rate-limited"],
    [500, "unavailable"],
  ] as const) {
    assert.equal(
      await probeTrial(id, "test", () => Promise.resolve(new Response("private", { status }))),
      expected,
    );
  }
  assert.equal(
    await probeTrial(id, "test", () => Promise.resolve(Response.json({ secret: "test" }))),
    "unexpected-shape",
  );
  assert.equal(
    await probeTrial(id, "test", () => {
      throw Error("private");
    }),
    "unavailable",
  );
  t.mock.timers.setTime(Date.parse("2027-01-22"));
  assert.equal(await probeTrial(id, "test", never), "blocked");
});
