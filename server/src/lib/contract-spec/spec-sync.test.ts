import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CONTRACTS, GAMES } from "../venue-data/feed-fake.ts";
import { mapContract } from "../venue-data/mapping.ts";
import { APPROVED_WORDING_TEMPLATES } from "../venue-data/templates.ts";
import { RETRIEVED } from "./extract-fake.ts";
import { syncSpecs, type SpecRow, type SpecSyncDeps } from "./spec-sync.ts";

const results = CONTRACTS.map((c) => mapContract(c, GAMES, APPROVED_WORDING_TEMPLATES));

function memory(clar: Record<string, { content: string; postedAt: number }[]> = {}) {
  const rows: SpecRow[] = [];
  let now = RETRIEVED;
  const deps: SpecSyncDeps = {
    now: () => now,
    confirmations: [],
    clarifications: (ref) => Promise.resolve(clar[ref] ?? []),
    latest: (ids) => {
      const m = new Map<string, SpecRow>();
      for (const r of rows)
        if (ids.includes(r.contractId) && (m.get(r.contractId)?.version ?? 0) < r.version)
          m.set(r.contractId, r);
      return Promise.resolve(m);
    },
    save: (r) => {
      rows.push(r);
      return Promise.resolve();
    },
  };
  return { deps, rows, tick: (ms: number) => (now += ms), clar };
}

void describe("syncSpecs (Task 013)", () => {
  void it("every mapped contract gets version 1 with completeness and the missing list", async () => {
    const m = memory();
    const r = await syncSpecs(m.deps, CONTRACTS, results);
    assert.deepEqual([r.created, r.changedForReview, r.unchanged], [6, 0, 0]);
    assert.ok(
      m.rows.every(
        (x) =>
          x.version === 1 && !x.complete && x.missing.includes("settlement.payoutPerContractUsd"),
      ),
    );
    assert.ok(m.rows.every((x) => x.validFrom === RETRIEVED));
  });
  void it("unchanged on the next pass; a new clarification makes a reviewed version 2 for that market's contracts", async () => {
    const m = memory();
    await syncSpecs(m.deps, CONTRACTS, results);
    m.tick(900_000);
    assert.equal((await syncSpecs(m.deps, CONTRACTS, results)).unchanged, 6);
    const ref = CONTRACTS[0].apiRules.marketRef ?? "";
    m.clar[ref] = [{ content: "Rules clarified.", postedAt: RETRIEVED + 1_000 }];
    m.tick(900_000);
    const r = await syncSpecs(m.deps, CONTRACTS, results);
    assert.deepEqual([r.created, r.changedForReview], [2, 2]);
    const v2 = m.rows.filter((x) => x.version === 2);
    assert.ok(
      v2.every((x) => x.reviewStatus === "changed_review" && x.validFrom === RETRIEVED + 1_800_000),
    );
  });
  void it("contracts whose game did not match are not specified (they are in the mapping queue)", async () => {
    const m = memory();
    const r = await syncSpecs(
      m.deps,
      CONTRACTS,
      results.map((x) => ({ ...x, canonicalGameId: null })),
    );
    assert.equal(r.created, 0);
  });
});
