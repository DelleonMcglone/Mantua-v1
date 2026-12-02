/**
 * Task 013 — keep every mapped contract's spec current. For each contract
 * whose game matched the schedule (Task 012), extract the spec with the
 * market's clarifications and the owner's confirmations, compare it with
 * the latest stored version, and store a new version only when it changed
 * (`versioning.ts`). A changed rules text is a version marked for review.
 */

import type { MappingResult } from "../venue-data/mapping.ts";
import type { VenueContract } from "../venue-data/model.ts";
import { completeness } from "./completeness.ts";
import type { SpecConfirmation } from "./confirmations.ts";
import type { ContractSpec } from "./model.ts";
import { extractPolymarketSpec } from "./polymarket-extract.ts";
import { nextVersion, type ReviewStatus, type SpecDiff } from "./versioning.ts";

export interface SpecRow {
  contractId: string;
  version: number;
  validFrom: number;
  rawHash: string;
  spec: ContractSpec;
  complete: boolean;
  missing: string[];
  diff: SpecDiff | null;
  reviewStatus: ReviewStatus;
}

export interface SpecSyncDeps {
  now: () => number;
  confirmations: readonly SpecConfirmation[];
  /** A market's clarifications (venue market ref), oldest first. */
  clarifications: (marketRef: string) => Promise<{ content: string; postedAt: number }[]>;
  latest: (contractIds: string[]) => Promise<Map<string, SpecRow>>;
  save: (row: SpecRow) => Promise<void>;
}

/**
 * @param deps clock, confirmations, clarification reader and the version store
 * @param contracts discovered contracts
 * @param results their Task 012 mappings
 * @returns how many versions were created, marked for review, or unchanged
 */
export async function syncSpecs(
  deps: SpecSyncDeps,
  contracts: readonly VenueContract[],
  results: readonly MappingResult[],
) {
  const byId = new Map(results.map((r) => [r.contractId, r]));
  const todo = contracts.filter((c) => byId.get(c.contractId)?.canonicalGameId != null);
  const latest = await deps.latest(todo.map((c) => c.contractId));
  const clar = new Map<string, { content: string; postedAt: number }[]>();
  const counts = { created: 0, changedForReview: 0, unchanged: 0 };
  const at = deps.now();
  for (const c of todo) {
    const m = byId.get(c.contractId);
    const ref = c.apiRules.marketRef;
    if (ref !== null && !clar.has(ref)) clar.set(ref, await deps.clarifications(ref));
    const spec = extractPolymarketSpec({
      contract: c,
      canonicalGameId: m?.canonicalGameId ?? null,
      outcome: m?.outcome ?? null,
      clarifications: ref === null ? [] : (clar.get(ref) ?? []),
      retrievedAt: at,
      confirmations: deps.confirmations,
    });
    const prev = latest.get(c.contractId) ?? null;
    const next = nextVersion(
      prev && {
        version: prev.version,
        validFrom: prev.validFrom,
        spec: prev.spec,
        rawHash: prev.rawHash,
        reviewStatus: prev.reviewStatus,
      },
      spec,
    );
    if (next.action === "none") {
      counts.unchanged += 1;
      continue;
    }
    const cmp = completeness(spec);
    await deps.save({
      contractId: c.contractId,
      version: next.version,
      validFrom: at,
      rawHash: spec.provenance.rawHash,
      spec,
      complete: cmp.complete,
      missing: [...cmp.missing, ...cmp.unrecognized.map((u) => `unread sentence: ${u}`)],
      diff: next.diff,
      reviewStatus: next.reviewStatus,
    });
    counts.created += 1;
    if (next.reviewStatus === "changed_review") counts.changedForReview += 1;
  }
  return counts;
}
