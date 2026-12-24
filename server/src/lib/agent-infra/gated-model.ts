/**
 * AGENT-02 — the one way a request reaches a provider. Before anything is
 * sent, to any provider, two checks run in this order:
 *
 *  1. Destination approval. A provider whose destination is not approved
 *     receives nothing at all: not the system text, not the user's
 *     message, not Mantua's own records. The rights registry's
 *     `INFERENCE_DESTINATIONS` is the only list that approves one; a
 *     caller's own list can take destinations away and never add one, so
 *     an alternate provider is refused until the registry holds it (D-191,
 *     review AI-10). Which source may go to it is the registry's too.
 *  2. The existing outbound inference gate (`screenRequest`), always in
 *     `enforce`, for that provider's own destination. Restricted tool
 *     results, and the text and tool inputs written after them, are
 *     withheld; declared input sources that are not authorized block the
 *     whole request.
 *
 * Failover: on a classified failure (credit exhausted, rate limit, outage)
 * the result is a clear user-facing error. Another provider is tried only
 * when its id is on `approvedFailover` (default empty) and its destination
 * is approved, and its request is screened again for its own destination.
 * There is no silent failover.
 *
 * Two further refusals, both before anything is sent:
 *
 *  - Tool-call ids. The rights gate attributes a tool result to a tool by
 *    its position and call id. A request in which a `tool_use` id is empty or
 *    appears twice cannot be attributed, so it is refused whole (review
 *    AI-1). `runTurn` refuses such a model response earlier still; this is
 *    the same rule for any other caller.
 *  - A pinned destination. A caller that has already been answered in this
 *    turn passes that destination back, and only a provider with the same
 *    destination is tried again, so the later rounds of one turn (tool
 *    inputs, a rewrite request) are not sent to a second destination
 *    (review AI-10).
 *
 * Usage: with a `usage` recorder, every call made to a provider leaves one
 * record, whether it answered, refused or failed. A request refused here was
 * never sent, so it leaves none. Without a recorder nothing is recorded.
 */

import { INFERENCE_DESTINATIONS } from "../data-sources/rights-registry.ts";
import {
  deniedSources,
  screenRequest,
  type Violation,
  WITHHELD_INPUT,
  WITHHELD_TEXT,
} from "../inference-gate/gate.ts";
import { isInMemoryFake } from "./fake-providers.ts";
import {
  classifyFailure,
  diagnosticOf,
  type ContentBlock,
  type FailureDiagnostic,
  FAILOVER_KINDS,
  type ModelProvider,
  type ModelRequest,
  type ModelResponse,
  type ProviderFailureKind,
  USER_MESSAGES,
} from "./provider.ts";
import { isLoopRefusal } from "./refusals.ts";
import type { CallInProgress, UsageRecorder } from "./usage-recorder.ts";

export interface Attempt {
  provider: string;
  destination: string;
  outcome:
    | "sent"
    | "failed"
    | "not_approved"
    | "blocked_by_rights_gate"
    /** The turn is pinned to another destination: nothing was sent here. */
    | "not_pinned";
  failure?: ProviderFailureKind;
  /** What kind of raw error it was (class name, status, code): never the provider's text. */
  diagnostic?: FailureDiagnostic;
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
      /** Where the request was sent: pass it back as the pin for the turn's later rounds. */
      destination: string;
      /** What the gate withheld from the request that was sent (ids and sizes, never content). */
      violations: Violation[];
      attempts: Attempt[];
    }
  | { ok: false; code: GatedFailureCode; message: string; attempts: Attempt[] };

/** Restricts a request to providers with this destination (the one that answered earlier in the turn). */
export interface DestinationPin {
  destination: string;
}

export interface GatedModel {
  complete(request: ModelRequest, pin?: DestinationPin): Promise<GatedResult>;
  /**
   * The sources for which a result of this tool is not sent to this
   * destination; none: it is sent. Absent: nothing is withheld.
   */
  withholds?(tool: string, destination: string): string[];
}

export interface GatedModelOptions {
  primary: ModelProvider;
  /** Candidates after the primary, in order. None is used unless approved below. */
  failover?: readonly ModelProvider[];
  /** Narrows the rights registry's destinations to these. One the registry does not list stays refused. */
  approvedDestinations?: readonly string[];
  /** Provider ids that may be failed over to. Default: none. */
  approvedFailover?: readonly string[];
  /** Sources of content the caller put straight into the system or user text. */
  inputSources?: readonly string[];
  /** Records each call made to a provider. Default: none. */
  usage?: UsageRecorder;
}

export const NOT_APPROVED_MESSAGE = "The analyst is not available right now.";
export const NOT_CLEARED_MESSAGE =
  "This request cannot be answered: it carries data that is not cleared for the analyst.";

type Screen = (
  request: ModelRequest,
  destination: string,
) => { request: ModelRequest; violations: Violation[]; blocked: boolean };

/**
 * @returns true when the gate could not attribute this request's tool
 *   results: a message whose content is neither text nor a list of
 *   blocks; a `tool_use` block whose id is missing, empty, or shared with
 *   another `tool_use` block anywhere in the conversation; or a
 *   `tool_result` whose `tool_use_id` is missing, repeats, or names no
 *   `tool_use` that came before it
 */
export function hasAmbiguousToolCallIds(request: ModelRequest): boolean {
  const used = new Set<string>();
  const answered = new Set<string>();
  const messages: unknown = request.messages;
  if (!Array.isArray(messages)) return true;
  for (const m of messages as unknown[]) {
    const content: unknown = (m as { content?: unknown } | null)?.content;
    if (typeof content === "string") continue;
    if (!Array.isArray(content)) return true;
    for (const b of content as unknown[]) {
      if (b === null || typeof b !== "object") return true;
      const block = b as { type?: unknown; id?: unknown; tool_use_id?: unknown };
      if (block.type === "tool_use") {
        const id = block.id;
        if (typeof id !== "string" || id.length === 0 || used.has(id)) return true;
        used.add(id);
      } else if (block.type === "tool_result") {
        const id = block.tool_use_id;
        if (typeof id !== "string" || !used.has(id) || answered.has(id)) return true;
        answered.add(id);
      }
    }
  }
  return false;
}

/** A provider with its id and destination as they were when the model was built. */
interface Candidate {
  provider: ModelProvider;
  id: string;
  destination: string;
}
/** Read once: a provider that later names another destination is still held to the one approved. */
const candidateOf = (provider: ModelProvider): Candidate => ({
  provider,
  id: provider.id,
  destination: provider.destination,
});

/** Who may be sent a request, fixed when the model is built. */
interface Route {
  primary: Candidate;
  failover: readonly Candidate[];
  /** Provider ids that may be failed over to. */
  failoverIds: readonly string[];
  /** Destinations that may be sent anything. */
  approved: readonly string[];
  /** Checked again for each candidate immediately before it is sent anything. */
  permitted?: (provider: ModelProvider) => boolean;
  usage?: UsageRecorder | undefined;
}

/** A recorder must not throw; if one does, the turn goes on as if there were none. */
const begin = (route: Route, c: Candidate): CallInProgress | undefined => {
  try {
    return route.usage?.begin(c.id, c.destination);
  } catch {
    return undefined;
  }
};
const settled = async (write: () => Promise<void> | undefined): Promise<void> => {
  try {
    await write();
  } catch {
    // The recorder reports its own failures; the turn is not one of them.
  }
};

async function run(
  route: Route,
  given: ModelRequest,
  screen: Screen,
  pin: DestinationPin | undefined,
): Promise<GatedResult> {
  const attempts: Attempt[] = [];
  let firstFailure: ProviderFailureKind | null = null;
  const candidates = [route.primary, ...route.failover];
  // The caller's request is copied once at entry into plain data, and that
  // copy is never handed to anyone: not to the screen, not to a provider.
  // Each candidate is screened from its own fresh copy of it and is sent a
  // further copy of what the screen returned (the screen returns unchanged
  // blocks by reference). So nothing the caller does to its object after
  // the call starts, and nothing one provider does to the request it was
  // handed, can change what the next candidate is screened from or sent.
  const cloned = (value: ModelRequest): ModelRequest | null => {
    try {
      return structuredClone(value);
    } catch {
      return null;
    }
  };
  const request = cloned(given);
  if (request === null || hasAmbiguousToolCallIds(request)) {
    attempts.push({
      provider: route.primary.id,
      destination: route.primary.destination,
      outcome: "blocked_by_rights_gate",
      withheld: 0,
    });
    return { ok: false, code: "data_not_cleared", message: NOT_CLEARED_MESSAGE, attempts };
  }
  let pinnedOut = 0;
  for (const [i, { provider, id, destination }] of candidates.entries()) {
    const base = { provider: id, destination };
    if (pin !== undefined && destination !== pin.destination) {
      attempts.push({ ...base, outcome: "not_pinned", withheld: 0 });
      pinnedOut += 1;
      continue;
    }
    const allowed =
      (route.permitted?.(provider) ?? true) &&
      route.approved.includes(destination) &&
      (i === 0 || route.failoverIds.includes(id));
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
    const fresh = cloned(request);
    const screened = fresh === null ? null : screen(fresh, destination);
    const outbound = screened === null ? null : cloned(screened.request);
    const withheld = screened?.violations.length ?? 0;
    if (screened === null || outbound === null || screened.blocked) {
      attempts.push({ ...base, outcome: "blocked_by_rights_gate", withheld });
      // A rights refusal is not a provider failure: no other provider is tried for it.
      if (firstFailure === null)
        return { ok: false, code: "data_not_cleared", message: NOT_CLEARED_MESSAGE, attempts };
      continue;
    }
    const call = begin(route, { provider, id, destination });
    try {
      const response = await provider.complete(outbound);
      await settled(() => call?.answered(response));
      attempts.push({ ...base, outcome: "sent", withheld });
      return {
        ok: true,
        response,
        provider: id,
        destination,
        violations: screened.violations,
        attempts,
      };
    } catch (e) {
      const failure = classifyFailure(e);
      await settled(() => call?.failed(failure, e));
      attempts.push({
        ...base,
        outcome: "failed",
        failure,
        diagnostic: diagnosticOf(e),
        withheld,
      });
      firstFailure ??= failure;
      if (!FAILOVER_KINDS.includes(failure)) break;
    }
  }
  if (firstFailure === null && pinnedOut > 0)
    return { ok: false, code: "provider_not_approved", message: NOT_APPROVED_MESSAGE, attempts };
  const kind = firstFailure ?? "unknown";
  return { ok: false, code: `provider_${kind}`, message: USER_MESSAGES[kind], attempts };
}

/**
 * A block goes back with every field it came with. Where the gate put its own
 * words in place of the content, the other fields go too: they came with it.
 */
const withoutExtras = (b: ContentBlock): ContentBlock => {
  if (b.type === "text" && b.text === WITHHELD_TEXT) return { type: "text", text: b.text };
  if (b.type === "tool_use" && b.input === WITHHELD_INPUT)
    return { type: "tool_use", id: b.id, name: b.name, input: b.input };
  return b;
};

/** @returns a model that screens every request with the rights gate before any provider sees it */
export function createGatedModel(opts: GatedModelOptions): GatedModel {
  const only = opts.approvedDestinations;
  const route: Route = {
    primary: candidateOf(opts.primary),
    failover: (opts.failover ?? []).map(candidateOf),
    failoverIds: [...(opts.approvedFailover ?? [])],
    approved: INFERENCE_DESTINATIONS.filter((d) => only === undefined || only.includes(d)),
    usage: opts.usage,
  };
  const screen: Screen = (request, destination) => {
    const out = screenRequest(request, {
      mode: "enforce",
      destination,
      ownRefusal: isLoopRefusal,
      ...(opts.inputSources ? { inputSources: opts.inputSources } : {}),
    });
    const messages = out.request.messages.map((m) =>
      typeof m.content === "string" ? m : { ...m, content: m.content.map(withoutExtras) },
    );
    return { ...out, request: { ...out.request, messages } };
  };
  return {
    complete: (request, pin) => run(route, request, screen, pin),
    withholds: deniedSources,
  };
}

/**
 * A provider that runs in this process and sends nothing anywhere. The
 * field is a type-level label only: it grants nothing (review AI-2).
 */
export type InMemoryProvider = ModelProvider & { readonly inMemoryFake: true };

/**
 * For synthetic fixtures only: a model over in-memory fakes with no rights
 * screening, so a harness whose made-up tools are not in the provenance
 * table can still be exercised.
 *
 * It takes only an object that one of this directory's fake constructors
 * (`scriptedProvider`, `plannerProvider`) built: `isInMemoryFake` reads a
 * module-private `WeakSet` in `fake-providers.ts` that nothing else can
 * add to, and the fakes are frozen, so a registered fake cannot be given
 * another `complete` afterwards. An object that merely sets
 * `inMemoryFake: true` is refused, so no real adapter can be reached
 * through this function.
 */
export function syntheticOnlyModel(
  primary: InMemoryProvider,
  failover: readonly InMemoryProvider[] = [],
  approvedFailover: readonly string[] = [],
): GatedModel {
  // Copies: the caller keeps no handle on the lists this model reads.
  const fakes = [primary, ...failover];
  for (const p of fakes)
    if (!isInMemoryFake(p))
      throw new Error("syntheticOnlyModel takes in-memory fake providers only");
  const route: Route = {
    primary: candidateOf(primary),
    failover: fakes.slice(1).map(candidateOf),
    failoverIds: [...approvedFailover],
    approved: fakes.map((p) => p.destination),
    // Asked again as each candidate is about to be sent the unscreened
    // request. This is redundant defence: the lists above are private
    // copies, a listed fake is frozen, and nothing can leave the
    // WeakSet, so no known trigger reaches this check with a provider
    // that construction did not already accept. It stays so that a
    // later change to any of those three does not silently reopen AI-2.
    permitted: isInMemoryFake,
  };
  const screen: Screen = (request) => ({ request, violations: [], blocked: false });
  return { complete: (request, pin) => run(route, request, screen, pin) };
}
