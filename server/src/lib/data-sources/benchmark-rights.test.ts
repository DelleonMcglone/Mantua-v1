import test from "node:test";
import assert from "node:assert/strict";
import {
  benchmarkReview,
  permissionFor,
  rightsRecord,
  retentionFor,
  researchExpiry,
} from "./rights-registry.ts";
import { preflight } from "../experiments/prospective-plan.ts";

test("NFL consensus analytics permission is limited to the reviewed use", () => {
  const review = benchmarkReview("the-odds-api", "nfl", "consensus");
  assert.equal(review?.evaluation, "authorized");
  assert.equal(review.derivatives, "authorized");
  assert.equal(review.retention, "permitted indefinitely");
  assert.equal(retentionFor(review.source).status, "set");
  assert.equal(benchmarkReview(review.source, "nba", "consensus"), null);
  assert.equal(benchmarkReview(review.source, "nfl", "results"), null);
  assert.equal(benchmarkReview("the-odds-api-multisport", "nfl", "consensus"), null);
  assert.equal(benchmarkReview("unknown", "nfl", "consensus"), null);
  // D-204 authorized the source's evaluation itself; the review still grants nothing to its neighbours.
  assert.equal(permissionFor(review.source, "evaluation"), "authorized");
  assert.equal(permissionFor("the-odds-api-multisport", "evaluation"), "unverified");
  assert.notEqual(permissionFor(review.source, "redistribute"), "authorized");
});
test("Sportradar storage and training do not prove consent for prediction markets", () => {
  const review = rightsRecord("sportradar-nfl")?.benchmark;
  assert.equal(review?.evaluation, "unverified");
  assert.match(review.basis, /written prediction-market consent/);
  assert.equal(permissionFor(review.source, "ingest_store"), "authorized");
  assert.equal(permissionFor(review.source, "evaluation"), "unverified");
});
test("Marketplace account evidence keeps results ineligible without altering other grants", () => {
  const plan = preflight();
  const result = plan.permissions.find((p) => p.source === "sportradar-nfl");
  assert.ok(result?.review);
  assert.match(result.review.basis, /D-185/);
  assert.match(result.review.basis, /zero subscriptions with Status All/);
  assert.deepEqual(
    [result.evaluation, result.derivatives, result.retention],
    ["unverified", "unverified", "unverified"],
  );
  assert.equal(result.internalRetention, "unset");
  assert.equal(result.ready, false);
  assert.ok(
    plan.blockers.some(
      (b) => b.includes("sportradar-nfl") && b.includes("written prediction-market consent"),
    ),
  );
  assert.deepEqual(plan.inventory.eligible, ["the-odds-api"]);
  assert.equal(plan.collectionAllowed, false);
  assert.equal(plan.liveTradingAllowed, false);
  assert.equal(plan.promotionAllowed, false);
});
test("Kalshi default API terms exclude storing and benchmarking venue depth", () => {
  assert.equal(permissionFor("kalshi", "ingest_store"), "prohibited");
  assert.equal(permissionFor("kalshi", "evaluation"), "prohibited");
  assert.equal(benchmarkReview("kalshi", "nfl", "depth")?.evaluation, "prohibited");
});
test("review evidence is visible without enabling collection or promotion, and clears no source for inference by itself", () => {
  const p = preflight();
  for (const r of p.permissions) {
    assert.equal(r.review?.reviewedOn, "2026-12-23");
    assert.match(r.review.terms, /^https:\/\//);
    assert.deepEqual(r.review, rightsRecord(r.source)?.benchmark);
  }
  // Only the source D-204 authorized; the two others stay denied whatever their review says.
  assert.deepEqual(
    p.permissions.map((r) => [
      r.source,
      permissionFor(r.source, "external_inference", "anthropic"),
    ]),
    [
      ["sportradar-nfl", "prohibited"],
      ["the-odds-api", "authorized"],
      ["kalshi", "prohibited"],
    ],
  );
  assert.deepEqual(p.inventory.eligible, ["the-odds-api"]);
  assert.equal(p.collectionAllowed, false);
  assert.equal(p.liveTradingAllowed, false);
  assert.equal(p.promotionAllowed, false);
});

test("retention limits apply only to fresh NFL research and never extend earlier expiries", () => {
  const t = Date.UTC(2027, 0, 1),
    day = 86400000;
  const id = "the-odds-api";
  assert.equal(researchExpiry(id, "nfl", "raw", t), t + 30 * day);
  assert.equal(researchExpiry(id, "nfl", "consensus", t), t + 2282 * day);
  assert.equal(researchExpiry(id, "nfl", "raw", t, t + 40 * day), t + 30 * day);
  assert.equal(researchExpiry(id, "nfl", "consensus", t, t + day), t + day);
  assert.equal(researchExpiry(id, "nfl", "unknown", t), null);
  assert.equal(researchExpiry(id, "nba", "raw", t), null);
  assert.equal(researchExpiry("sportradar-nfl", "nfl", "consensus", t), null);
  assert.equal(researchExpiry(id, "nfl", "raw", NaN), null);
  assert.equal(researchExpiry(id, "nfl", "raw", t, NaN), null);
  assert.equal(retentionFor("the-odds-api-multisport").status, "unset");
});
