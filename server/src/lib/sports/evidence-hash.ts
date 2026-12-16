/**
 * Track D3 — a fingerprint of every resolution's evidence bundle.
 *
 * When a resolution row is written, the sha256 of its evidence (the S-026
 * bundle stored as `source_payload`) is stored beside it as
 * `evidence_hash`. JSON is canonicalized first (keys sorted at every level,
 * the value as it reads back from jsonb), so Postgres reordering keys does
 * not change the hash. `checkEvidenceHash` recomputes it from the stored
 * payload: a mismatch means the evidence changed after the fact.
 *
 * This is a hash, not a signature: it shows the bundle is unchanged since
 * it was written, not who wrote it. Signed attestations would need a new
 * signing key, which is the owner's decision (spec: no new signing
 * authority without approval). Pure.
 */

import { createHash } from "node:crypto";

/** JSON with keys sorted at every level; the value round-trips through JSON first (Dates → ISO strings). */
export function canonicalJson(value: unknown): string {
  const plain: unknown = JSON.parse(JSON.stringify(value ?? null));
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v !== null && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
          )
        : v;
  return JSON.stringify(sort(plain));
}

export const evidenceHash = (payload: unknown): string =>
  createHash("sha256").update(canonicalJson(payload)).digest("hex");

export type EvidenceCheck = "match" | "mismatch" | "no_hash";

/** @param row a stored resolution's payload and hash (null for rows written before migration 0082) */
export function checkEvidenceHash(row: {
  sourcePayload: unknown;
  evidenceHash: string | null;
}): EvidenceCheck {
  if (row.evidenceHash === null) return "no_hash";
  return evidenceHash(row.sourcePayload) === row.evidenceHash ? "match" : "mismatch";
}
