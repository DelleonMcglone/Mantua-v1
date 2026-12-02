/**
 * Task 013 — is a spec complete? Only when every payout-affecting field is
 * known (from the venue API, the rules text or the owner's confirmation)
 * and the rules text had no sentence that could not be read. Only a
 * spec-complete contract may be used by EV, trade quality or trade
 * preview; everything else goes to the review queue with this list.
 */

import { fieldAt } from "./field.ts";
import { PAYOUT_FIELDS, type ContractSpec, type PayoutField } from "./model.ts";

export interface Completeness {
  complete: boolean;
  missing: PayoutField[];
  unrecognized: string[];
}

/**
 * @param spec the spec
 * @returns whether it is complete, the unknown payout fields, and unread sentences
 */
export function completeness(spec: ContractSpec): Completeness {
  const missing = PAYOUT_FIELDS.filter((p) => fieldAt(spec, p)?.status !== "known");
  const unrecognized = [...spec.provenance.unrecognized];
  return { complete: missing.length === 0 && unrecognized.length === 0, missing, unrecognized };
}
