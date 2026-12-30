import assert from "node:assert/strict";
import { test } from "node:test";
import { providerShadow, syntheticShadow } from "./provider-shadow.ts";

test("prohibited or unverified evaluation refuses both feeds before reading observations", () => {
  const r = providerShadow("nfl", "espn-site-api", "sportradar-nfl", () =>
    assert.fail("read denied"),
  );
  assert.equal(r.blocked, true);
  assert.equal(r.comparison, null);
  assert.deepEqual(
    r.sources.map((s) => [s.commercial, s.evaluation, s.settlement]),
    [
      ["unverified", "prohibited", "unverified"],
      ["permitted", "unverified", "unverified"],
    ],
  );
});
test("unknown, identical and out-of-league sources fail closed", () => {
  for (const candidate of ["unknown", "espn-site-api", "sportradar-nfl"]) {
    assert.throws(
      () => providerShadow("nba", "espn-site-api", candidate, () => null),
      /Unknown|Distinct/,
    );
  }
});
test("independent denominators include absent finals and failed or missing polls", () => {
  const r = syntheticShadow();
  assert.equal(r.incumbent.completeness, 0.5);
  assert.equal(r.incumbent.reliability, 1 / 3);
  assert.equal(r.incumbent.missingPolls, 1);
  assert.equal(r.candidate.completeness, 1);
  assert.equal(r.candidate.reliability, 1);
  assert.equal(r.incumbent.totalUsdCents, 200);
  assert.equal(r.candidate.totalUsdCents, null);
});
test("out-of-order corrections change agreement without rewriting first arrival", () => {
  const r = syntheticShadow();
  assert.equal(r.incumbent.p95FirstFinalMs, 10);
  assert.equal(r.candidate.p95FirstFinalMs, 30);
  assert.equal(r.incumbent.correctionRate, 1);
  assert.equal(r.candidate.correctionRate, 0);
  assert.equal(r.paired, 1);
  assert.equal(r.disagreements, 1);
  assert.equal(r.independentCorroboration, "unverified");
  assert.equal(r.replacementAuthorized, false);
});
