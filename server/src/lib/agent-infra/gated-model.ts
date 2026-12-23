/**
 * AGENT-02 — the one way a request reaches a provider. Before anything is
 * sent, to any provider, two checks run in this order:
 *
 *  1. Destination approval. A provider whose destination is not on the
 *     approved list receives nothing at all: not the system text, not the
 *     user's message, not Mantua's own records. The default list is the
 *     rights registry's `INFERENCE_DESTINATIONS`, so an alternate provider
 *     is unapproved until someone passes it in explicitly (D-191).
 *  2. The existing outbound inference gate (`screenRequest`), always in
 *     `enforce`, for that provider's own destination. Restricted tool
 *     results and text derived from them are withheld; declared input
 *     sources that are not authorized block the whole request.
 *
 * Failover: on a classified failure (credit exhausted, rate limit, outage)
 * the result is a clear user-facing error. Another provider is tried only
 * when its id is on `approvedFailover` (default empty) and its destination
 * is approved, and its request is screened again for its own destination.
 * There is no silent failover.
 */

import { INFERENCE_DESTINATIONS } from "../data-sources/rights-registry.ts";
import { screenRequest, type Violation } from "../inference-gate/gate.ts";
import {
  classifyFailure,
  FAILOVER_KINDS,
  type ModelProvider,
  type ModelRequest,
  type ModelResponse,
  type ProviderFailureKind,
  USER_MESSAGES,
} from "./provider.ts";

export interface Attempt {
  provider: string;
  destination: string;
  outcome: "sent" | "failed" | "not_approved" | "blocked_by_rights_gate";
  failure?: ProviderFailureKind;
  /** How many pieces of content the rights gate withheld from this request. */
  withheld: number;
}

export type GatedFailureCode =
  | "provider_not_approved"
  | "data_not_cleared"
  | `provider_${ProviderFailureKind}`;

export type GatedResult =
  | {
      ok: true;
      response: ModelResponse;
      provider: string;
      /** What the gate withheld from the request that was sent (ids and sizes, never content). */
      violations: Violation[];
      attempts: Attempt[];
    }
  | { ok: false; code: GatedFailureCode; message: string; attempts: Attempt[] };

export interface GatedModel {
  complete(request: ModelRequest): Promise<GatedResult>;
}

export interface GatedModelOptions {
  primary: ModelProvider;
  /** Candidates after the primary, in order. None is used unless approved below. */
  failover?: readonly ModelProvider[];
  /** Destinations that may receive a request. Default: the rights registry's list. */
  approvedDestinations?: readonly string[];
  /** Provider ids that may be failed over to. Default: none. */
  approvedFailover?: readonly string[];
  /** Sources of content the caller put straight into the system or user text. */
  inputSources?: readonly string[];
}

export const NOT_APPROVED_MESSAGE = "The analyst is not available right now.";
export const NOT_CLEARED_MESSAGE =
  "This request cannot be answered: it carries data that is not cleared for the analyst.";

type Screen = (
  request: ModelRequest,
  destination: string,
) => { request: ModelRequest; violations: Violation[]; blocked: boolean };

async function run(
  opts: GatedModelOptions,
  request: ModelRequest,
  screen: Screen,
  approved: readonly string[],
): Promise<GatedResult> {
  const attempts: Attempt[] = [];
  const failoverIds = opts.approvedFailover ?? [];
  let firstFailure: ProviderFailureKind | null = null;
  const candidates = [opts.primary, ...(opts.failover ?? [])];
  for (const [i, provider] of candidates.entries()) {
    const base = { provider: provider.id, destination: provider.destination };
    const allowed =
      approved.includes(provider.destination) && (i === 0 || failoverIds.includes(provider.id));
    if (!allowed) {
      attempts.push({ ...base, outcome: "not_approved", withheld: 0 });
      if (i === 0)
        return {
          ok: false,
          code: "provider_not_approved",
          message: NOT_APPROVED_MESSAGE,
          attempts,
        };
      continue;
    }
    const screened = screen(request, provider.destination);
    const withheld = screened.violations.length;
    if (screened.blocked) {
      attempts.push({ ...base, outcome: "blocked_by_rights_gate", withheld });
      // A rights refusal is not a provider failure: no other provider is tried for it.
      if (firstFailure === null)
        return { ok: false, code: "data_not_cleared", message: NOT_CLEARED_MESSAGE, attempts };
      continue;
    }
    try {
      const response = await provider.complete(screened.request);
      attempts.push({ ...base, outcome: "sent", withheld });
      return {
        ok: true,
        response,
        provider: provider.id,
        violations: screened.violations,
        attempts,
      };
    } catch (e) {
      const failure = classifyFailure(e);
      attempts.push({ ...base, outcome: "failed", failure, withheld });
      firstFailure ??= failure;
      if (!FAILOVER_KINDS.includes(failure)) break;
    }
  }
  const kind = firstFailure ?? "unknown";
  return { ok: false, code: `provider_${kind}`, message: USER_MESSAGES[kind], attempts };
}

/** @returns a model that screens every request with the rights gate before any provider sees it */
export function createGatedModel(opts: GatedModelOptions): GatedModel {
  const approved = opts.approvedDestinations ?? INFERENCE_DESTINATIONS;
  const screen: Screen = (request, destination) =>
    screenRequest(request, {
      mode: "enforce",
      destination,
      ...(opts.inputSources ? { inputSources: opts.inputSources } : {}),
    });
  return { complete: (request) => run(opts, request, screen, approved) };
}

/** A provider that runs in this process and sends nothing anywhere. */
export type InMemoryProvider = ModelProvider & { readonly inMemoryFake: true };

/**
 * For synthetic fixtures only: a model over in-memory fakes with no rights
 * screening, so a harness whose made-up tools are not in the provenance
 * table can still be exercised. It refuses anything that is not marked as
 * an in-memory fake, so no real adapter can be reached through it.
 */
export function syntheticOnlyModel(
  primary: InMemoryProvider,
  failover: readonly InMemoryProvider[] = [],
  approvedFailover: readonly string[] = [],
): GatedModel {
  for (const p of [primary, ...failover])
    if ((p as { inMemoryFake?: unknown }).inMemoryFake !== true)
      throw new Error("syntheticOnlyModel takes in-memory fake providers only");
  const approved = [primary, ...failover].map((p) => p.destination);
  const screen: Screen = (request) => ({ request, violations: [], blocked: false });
  return {
    complete: (request) => run({ primary, failover, approvedFailover }, request, screen, approved),
  };
}
