/**
 * Task 013 — spec versions. A spec retrieved again creates a new version
 * only when its content changed (retrieval time aside). When the raw rules
 * text changed (description or a clarification) the new version is marked
 * `changed_review` and raises an alert; a change only in API fields or
 * owner confirmations is a plain new version. Each version is valid from
 * its retrieval time: `specAsOf` returns the rules Mantua knew at a time,
 * so new rules are never applied to past data. Pure.
 */

import { fieldAt, fieldPaths } from "./field.ts";
import type { ContractSpec } from "./model.ts";

export type ReviewStatus = "initial" | "changed_review" | "acknowledged";

export interface StoredVersion {
  version: number;
  validFrom: number;
  spec: ContractSpec;
  rawHash: string;
  reviewStatus: ReviewStatus;
}

export type NextVersion =
  | { action: "none" }
  | { action: "create"; version: number; reviewStatus: ReviewStatus; diff: SpecDiff | null };

export interface SpecDiff {
  fields: string[];
  textAdded: string[];
  textRemoved: string[];
}

/**
 * JSON with object keys sorted at every level. A spec read back from
 * Postgres jsonb has its keys in jsonb's order, not the extractor's, so
 * two equal specs must not differ by key order (they did: every re-sync
 * created a new version).
 */
const stable = (x: unknown): unknown =>
  Array.isArray(x)
    ? x.map(stable)
    : x !== null && typeof x === "object"
      ? Object.fromEntries(
          Object.entries(x)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, v]) => [k, stable(v)]),
        )
      : x;
const content = (s: ContractSpec): string =>
  JSON.stringify(stable({ ...s, provenance: { ...s.provenance, retrievedAt: 0 } }));
const lines = (t: string): string[] =>
  t
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

/**
 * The difference between two specs: changed fields, and added / removed lines of rules text.
 * @param a the earlier spec
 * @param b the later spec
 */
export function diffSpecs(a: ContractSpec, b: ContractSpec): SpecDiff {
  const fields = fieldPaths(b).filter(
    (p) => JSON.stringify(stable(fieldAt(a, p))) !== JSON.stringify(stable(fieldAt(b, p))),
  );
  const la = lines(a.provenance.rawText);
  const lb = lines(b.provenance.rawText);
  return {
    fields,
    textAdded: lb.filter((l) => !la.includes(l)),
    textRemoved: la.filter((l) => !lb.includes(l)),
  };
}

/**
 * What to store for a freshly extracted spec.
 * @param latest the latest stored version, or null
 * @param spec the spec just extracted
 */
export function nextVersion(latest: StoredVersion | null, spec: ContractSpec): NextVersion {
  if (latest === null)
    return {
      action: "create" as const,
      version: 1,
      reviewStatus: "initial" as ReviewStatus,
      diff: null,
    };
  if (content(latest.spec) === content(spec)) return { action: "none" };
  const textChanged = latest.rawHash !== spec.provenance.rawHash;
  return {
    action: "create",
    version: latest.version + 1,
    reviewStatus: textChanged ? "changed_review" : "initial",
    diff: diffSpecs(latest.spec, spec),
  };
}

/**
 * The version in force at a time.
 * @param versions one contract's versions, any order
 * @param asOf unix ms
 */
export function specAsOf<V extends { validFrom: number; version: number }>(
  versions: readonly V[],
  asOf: number,
): V | null {
  return (
    [...versions]
      .filter((v) => v.validFrom <= asOf)
      .sort((a, b) => b.validFrom - a.validFrom || b.version - a.version)[0] ?? null
  );
}
