import test from "node:test";
import assert from "node:assert/strict";
import { benchmarkReview, permissionFor, rightsRecord, retentionFor } from "./rights-registry.ts";
import { preflight } from "../experiments/prospective-plan.ts";

test("NFL consensus analytics permission is limited to the reviewed use", () => {
  const review = benchmarkReview("the-odds-api", "nfl", "consensus");
  assert.equal(review?.evaluation, "authorized");
  assert.equal(review.derivatives, "authorized");
  assert.equal(review.retention, "permitted indefinitely");
  assert.equal(retentionFor(review.source).status, "unset");
  assert.equal(benchmarkReview(review.source, "nba", "consensus"), null);
  assert.equal(benchmarkReview(review.source, "nfl", "results"), null);
  assert.equal(benchmarkReview("the-odds-api-multisport", "nfl", "consensus"), null);
  assert.equal(benchmarkReview("unknown", "nfl", "consensus"), null);
  assert.equal(permissionFor(review.source, "evaluation"), "unverified");
  assert.notEqual(permissionFor(review.source, "redistribute"), "authorized");
});
test("Sportradar storage and training do not prove consent for prediction markets", () => {
  const review = rightsRecord("sportradar-nfl")?.benchmark;
  assert.equal(review?.evaluation, "unverified");
  assert.match(review.basis, /written prediction-market consent/);
  assert.equal(permissionFor(review.source, "ingest_store"), "authorized");
  assert.equal(permissionFor(review.source, "evaluation"), "unverified");
});
test("Kalshi default API terms exclude storing and benchmarking venue depth", () => {
  assert.equal(permissionFor("kalshi", "ingest_store"), "prohibited");
  assert.equal(permissionFor("kalshi", "evaluation"), "prohibited");
  assert.equal(benchmarkReview("kalshi", "nfl", "depth")?.evaluation, "prohibited");
});
test("review evidence is visible without enabling collection, promotion or external inference", () => {
  const p = preflight();
  for (const r of p.permissions) {
    assert.equal(r.review?.reviewedOn, "2026-12-23");
    assert.match(r.review.terms, /^https:\/\//);
    assert.deepEqual(r.review, rightsRecord(r.source)?.benchmark);
    assert.notEqual(permissionFor(r.source, "external_inference", "anthropic"), "authorized");
  }
  assert.deepEqual(p.inventory.eligible, []);
  assert.equal(p.collectionAllowed, false);
  assert.equal(p.liveTradingAllowed, false);
  assert.equal(p.promotionAllowed, false);
});
