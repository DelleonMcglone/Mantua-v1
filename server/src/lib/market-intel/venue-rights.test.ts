import assert from "node:assert/strict";
import { test } from "node:test";
import { venueRights, type RightsReader } from "./venue-rights.ts";

const reader = (over: Partial<RightsReader> = {}): RightsReader => ({
  display: () => "authorized",
  commercial: () => ({ decision: "approved", basis: "synthetic" }),
  inference: () => "authorized",
  ...over,
});

void test("the registries as they stand: Kalshi is restricted, Polymarket usable with conditions", () => {
  const kalshi = venueRights("kalshi");
  assert.equal(kalshi.usable, false);
  assert.equal(kalshi.label, "restricted");
  assert.equal(kalshi.source, "kalshi");
  assert.match(kalshi.reasons.join("; "), /commercial use is prohibited/);
  const poly = venueRights("polymarket");
  assert.equal(poly.usable, true);
  assert.equal(poly.label, "permitted_with_conditions");
  assert.equal(poly.source, "polymarket-intl");
});

void test("the registries as they stand: no venue is authorized for a model provider (D-191)", () => {
  for (const venue of ["polymarket", "kalshi"]) {
    const r = venueRights(venue, { inferenceDestination: "anthropic" });
    assert.equal(r.usable, false, venue);
    assert.match(r.reasons.join("; "), /sending to anthropic is unverified/);
  }
});

void test("a venue with no registry entry is restricted", () => {
  for (const venue of ["some-new-venue", "", "Polymarket"]) {
    const r = venueRights(venue, { reader: reader() });
    assert.equal(r.usable, false);
    assert.equal(r.label, "restricted");
    assert.equal(r.source, null);
  }
});

void test("default deny: every check must pass", () => {
  assert.deepEqual(venueRights("polymarket", { reader: reader() }), {
    venue: "polymarket",
    source: "polymarket-intl",
    usable: true,
    label: "permitted",
    reasons: [],
  });
  for (const p of ["unverified", "suspended", "prohibited"] as const)
    assert.equal(
      venueRights("polymarket", { reader: reader({ display: () => p }) }).usable,
      false,
      p,
    );
  for (const decision of ["prohibited", "unknown"] as const)
    assert.equal(
      venueRights("polymarket", {
        reader: reader({ commercial: () => ({ decision, basis: "x" }) }),
      }).usable,
      false,
      decision,
    );
  assert.equal(
    venueRights("polymarket", { reader: reader({ commercial: () => null }) }).usable,
    false,
  );
  const conditional = venueRights("polymarket", {
    reader: reader({ commercial: () => ({ decision: "restricted", basis: "x" }) }),
  });
  assert.equal(conditional.usable, true);
  assert.equal(conditional.label, "permitted_with_conditions");
  // the provider is checked only when one is named
  const strict = reader({ inference: () => "unverified" });
  assert.equal(venueRights("polymarket", { reader: strict }).usable, true);
  assert.equal(
    venueRights("polymarket", { reader: strict, inferenceDestination: "anthropic" }).usable,
    false,
  );
});
