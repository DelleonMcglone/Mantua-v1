/**
 * Task 013 — apply the owner's confirmations to a spec: an unknown field
 * with a matching confirmation becomes known, source `owner_confirmed`,
 * with the decision id in its note. A known field is never overwritten by
 * a confirmation: what the venue states wins, and a conflict is visible.
 */

import { fieldAt, fieldPaths, known } from "./field.ts";
import type { ContractSpec, FieldPath } from "./model.ts";
import type { SpecConfirmation } from "./confirmations.ts";

/**
 * @param spec the extracted spec
 * @param lookup the confirmation for a field path, or null
 * @returns a new spec with confirmations applied
 */
export function extractedWithConfirmations(
  spec: ContractSpec,
  lookup: (field: FieldPath) => SpecConfirmation | null,
): ContractSpec {
  const out = structuredClone(spec);
  for (const path of fieldPaths(spec)) {
    const f = fieldAt(spec, path);
    const c = lookup(path as FieldPath);
    if (!f || f.status === "known" || !c) continue;
    const [section, name] = path.split(".") as [keyof ContractSpec, string];
    (out[section] as Record<string, unknown>)[name] = known(
      c.value,
      "owner_confirmed",
      `${c.decision} (${c.approvedOn})`,
    );
  }
  return out;
}
