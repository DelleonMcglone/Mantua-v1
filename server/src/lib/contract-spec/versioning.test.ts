import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { input, RETRIEVED } from "./extract-fake.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { nextVersion, specAsOf, type StoredVersion } from "./versioning.ts";

const v1 = extractPolymarketSpec(input("moneyline", "Bills"));
const stored = (version: number, spec = v1, validFrom = RETRIEVED): StoredVersion => ({
  version,
  validFrom,
  spec,
  rawHash: spec.provenance.rawHash,
  reviewStatus: "initial",
});

void describe("nextVersion (Task 013 versioning)", () => {
  void it("the first sight of a contract is version 1, no review", () => {
    assert.deepEqual(nextVersion(null, v1), {
      action: "create",
      version: 1,
      reviewStatus: "initial",
      diff: null,
    });
  });
  void it("the same spec retrieved again creates nothing", () => {
    const again = extractPolymarketSpec(
      input("moneyline", "Bills", { retrievedAt: RETRIEVED + 900_000 }),
    );
    assert.deepEqual(nextVersion(stored(1), again), { action: "none" });
  });
  void it("a clarification changes the raw text: new version, diff, review", () => {
    const clarified = extractPolymarketSpec(
      input("moneyline", "Bills", {
        clarifications: [{ content: "A tie now resolves to the home team.", postedAt: RETRIEVED }],
        retrievedAt: RETRIEVED + 60_000,
      }),
    );
    const r = nextVersion(stored(1), clarified);
    assert.ok(r.action === "create");
    assert.deepEqual([r.version, r.reviewStatus], [2, "changed_review"]);
    assert.ok(r.diff);
    assert.deepEqual(r.diff.textAdded, [
      "Clarification (posted 2026-11-21T19:30:00.000Z): A tie now resolves to the home team.",
    ]);
    assert.deepEqual(r.diff.textRemoved, []);
  });
  void it("an API field change without new text is a new version with the field diff, no text review", () => {
    const i = input("moneyline", "Bills");
    const s = extractPolymarketSpec({ ...i, contract: { ...i.contract, tickSize: 0.001 } });
    const r = nextVersion(stored(1), s);
    assert.ok(r.action === "create");
    assert.deepEqual([r.reviewStatus, r.diff?.fields], ["initial", ["trading.tickSize"]]);
  });
});

void describe("specAsOf (no look-ahead)", () => {
  const versions = [stored(1, v1, 1000), stored(2, v1, 5000)];
  void it("returns the version in force at as_of, never a later one", () => {
    assert.equal(specAsOf(versions, 999), null);
    assert.equal(specAsOf(versions, 1000)?.version, 1);
    assert.equal(specAsOf(versions, 4999)?.version, 1);
    assert.equal(specAsOf(versions, 5000)?.version, 2);
  });
});

void describe("nextVersion — key order (the spec comes back from jsonb reordered)", () => {
  const reorder = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(reorder)
      : x !== null && typeof x === "object"
        ? Object.fromEntries(
            Object.entries(x)
              .reverse()
              .map(([k, v]) => [k, reorder(v)]),
          )
        : x;
  void it("the same spec with its keys in another order is unchanged: no new version", () => {
    const spec = extractPolymarketSpec(input("moneyline", "Bills"));
    const stored = reorder(spec) as typeof spec;
    assert.notEqual(JSON.stringify(stored), JSON.stringify(spec));
    assert.deepEqual(
      nextVersion(
        {
          version: 3,
          validFrom: 0,
          spec: stored,
          rawHash: spec.provenance.rawHash,
          reviewStatus: "initial",
        },
        spec,
      ),
      { action: "none" },
    );
  });
  void it("a real change is still a new version", () => {
    const spec = extractPolymarketSpec(input("moneyline", "Bills"));
    const changed = {
      ...spec,
      trading: { ...spec.trading, minOrderSize: { ...spec.trading.minOrderSize, value: 7 } },
    } as typeof spec;
    const next = nextVersion(
      {
        version: 3,
        validFrom: 0,
        spec: reorder(spec) as typeof spec,
        rawHash: spec.provenance.rawHash,
        reviewStatus: "initial",
      },
      changed,
    );
    assert.deepEqual([next.action, next.action === "create" ? next.version : null], ["create", 4]);
  });
});
