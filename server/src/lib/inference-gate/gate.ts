/**
 * The outbound inference gate (D-191, E-1): the one place that decides
 * which source content may leave for an external model provider.
 *
 * `screenRequest` is pure. It reads a whole outbound request (every
 * message, on every call) and finds content that came from a source the
 * rights registry does not authorize for `external_inference` at this
 * destination. Because the whole request is screened each time, nothing
 * gets through by being old: conversation history, a retry, a cached
 * prefix and a replayed tool result are all screened again.
 *
 *  - A tool result is attributed to the tool that produced it
 *    (provenance.ts), by position and id: only a call in the assistant
 *    turn right before it counts, and an id used twice there, by two calls
 *    or two results, names no tool (F-1). An unclassified tool, or a
 *    result with no single call behind it, is unverified.
 *  - Whatever the assistant wrote after an unauthorized tool result is
 *    treated as derived from it: text (a summary carries what it
 *    summarizes), tool-call inputs (a model can repeat the result in its
 *    next call) and thinking (AI-10). So is the result of a call whose
 *    input was withheld, even an own-records one: tools echo their input.
 *    A result that is already a withheld notice counts too: the request
 *    cannot show whether the model that wrote what follows read the data
 *    or the notice.
 *  - A restricted result the caller replaced with its view (model-view.ts:
 *    a fixed notice and Mantua's own fields) passes, and marks nothing after
 *    it: the content itself shows the model was not given the data. The gate
 *    checks the content, not the caller's claim.
 *  - A destination the rights registry does not list is sent nothing.
 *  - A caller that puts source content straight into the system or user
 *    text declares it as `inputSources`.
 *
 * Modes (`INFERENCE_GATE`): `off` does nothing; `audit` records what it
 * would withhold and sends the request unchanged; `enforce` withholds.
 * Audit mode is a measurement, not permission: content it reports is
 * still restricted.
 *
 * A violation record holds the surface, destination, tool, source ids and
 * a size. It never holds the content.
 */
import { logger } from "../logger.ts";
import { INFERENCE_DESTINATIONS, isAuthorized } from "../data-sources/rights-registry.ts";
import { isModelView } from "./model-view.ts";
import { sourcesOfTool, SURFACES, type Surface, TOOL_SOURCES } from "./provenance.ts";

export type GateMode = "off" | "audit" | "enforce";

export function gateMode(value: string | undefined = process.env["INFERENCE_GATE"]): GateMode {
  return value === "audit" || value === "enforce" ? value : "off";
}

/** The minimum of a provider request the gate reads. Other fields pass through. */
export interface Block {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  tool_use_id?: string;
  content?: unknown;
  input?: unknown;
  [k: string]: unknown;
}
export interface Message {
  role: string;
  content: string | Block[];
}
export interface OutboundRequest {
  messages: Message[];
  tools?: { name?: string }[];
  [k: string]: unknown;
}

export interface Violation {
  kind:
    | "tool_result"
    | "derived_text"
    | "derived_input"
    | "derived_result"
    | "derived_thinking"
    | "declared_input"
    | "unknown_destination";
  /** The tool whose result or input it is. Null for a call to a tool that is not classified: its name is the model's text. */
  tool: string | null;
  /** The source ids that are not authorized ("unclassified" for an unknown tool). */
  sources: string[];
  /** Size of the content in characters. The content itself is never kept. */
  size: number;
}

export interface Screened<R extends OutboundRequest> {
  request: R;
  violations: Violation[];
  /** True when the destination is unknown or a declared input source is not authorized: the request must not be sent. */
  blocked: boolean;
}

/** What the model reads in place of a withheld tool result. */
export const WITHHELD_RESULT = JSON.stringify({
  withheld: true,
  reason: "data_rights_policy",
  message:
    "This data is not available right now. Tell the user this information is unavailable at the moment and do not guess or fill it in from memory.",
});
/**
 * What the model reads in place of an own-records result withheld only
 * because its call's input was. The call may have been an action, and "not
 * available right now" would invite the model to make it again. The gate
 * cannot tell what the call did, so this claims only that it was made.
 */
export const WITHHELD_RECEIPT = JSON.stringify({
  withheld: true,
  reason: "data_rights_policy",
  message:
    "This call was made. Its result cannot be shown here. Do not make the call again. Tell the user to check their own records to see what happened, and do not guess.",
});
const isWithheldNotice = (content: unknown): boolean =>
  content === WITHHELD_RESULT || content === WITHHELD_RECEIPT;
export const WITHHELD_TEXT = "[An earlier answer is not available.]";
/** What stands in for a withheld tool input. An object, as the provider requires. */
export const WITHHELD_INPUT: Readonly<Record<string, unknown>> = Object.freeze({ withheld: true });

export class InferenceBlocked extends Error {
  readonly sources: readonly string[];
  constructor(sources: readonly string[]) {
    super("This request cannot be sent: it carries data that is not cleared for the provider.");
    this.name = "InferenceBlocked";
    this.sources = sources;
  }
}

const sizeOf = (v: unknown): number =>
  typeof v === "string"
    ? v.length
    : ((JSON.stringify(v ?? null) as string | undefined) ?? "").length;

/** True when the rights registry lists this external destination. */
export const isKnownDestination = (destination: string): boolean =>
  (INFERENCE_DESTINATIONS as readonly string[]).includes(destination);

/**
 * What a tool input holds: nothing (no fields), the stand-in for a withheld
 * one, or content. Only a plain object can be the first two: anything that
 * could be written out as something else (an array, a class instance, a
 * `toJSON`, a getter, a hidden or symbol key) is content.
 */
function inputHolds(input: unknown): "nothing" | "stand_in" | "content" {
  if (input === null || typeof input !== "object") return "content";
  const proto: unknown = Object.getPrototypeOf(input);
  if ((proto !== Object.prototype && proto !== null) || "toJSON" in input) return "content";
  const keys = Reflect.ownKeys(input);
  if (keys.length === 0) return "nothing";
  return keys.length === 1 && Object.getOwnPropertyDescriptor(input, "withheld")?.value === true
    ? "stand_in"
    : "content";
}

/** Source ids a tool's result may not carry to this destination. */
export function deniedSources(tool: string, destination: string): string[] {
  const sources = sourcesOfTool(tool);
  if (sources === null) return ["unclassified"];
  return sources.filter((s) => !isAuthorized(s, "external_inference", destination));
}

/** Which surface a request belongs to, from the tools it offers. For records only. */
export function surfaceOf(request: OutboundRequest): Surface | "unknown" {
  const names = (request.tools ?? []).flatMap((t) => (t.name ? [t.name] : []));
  return names.some((n) => n.startsWith("mantua_"))
    ? "sports_agent"
    : names.includes("list_source_records")
      ? "research"
      : names.includes("search_help")
        ? "support"
        : names.includes("get_league_schedule")
          ? "home_chat"
          : names.some((n) => Object.hasOwn(TOOL_SOURCES, n))
            ? "assistant"
            : "unknown";
}

/** A tool call: its tool, and where it is (`message:block`). */
interface Call {
  tool: string;
  at: string;
}

/**
 * The call behind each tool result, keyed `message:block`. A result with no
 * entry has no single call it can belong to: its id is missing, is not in
 * the assistant turn right before it, or is used more than once there.
 */
function callsBehindResults(messages: readonly Message[]): Map<string, Call> {
  const behind = new Map<string, Call>();
  /** Calls of the last assistant turn; null once an id is seen twice. */
  let calls = new Map<string, Call | null>();
  let results = new Map<string, string[]>();
  const settle = () => {
    for (const [id, at] of results) {
      const call = calls.get(id);
      const [only, ...more] = at;
      if (call && only && more.length === 0) behind.set(only, call);
    }
    results = new Map();
  };
  // An empty message, or one that is not the user's, does not end the assistant's turn.
  let answered = false;
  messages.forEach((m, i) => {
    if (m.role === "assistant" && answered) {
      settle();
      calls = new Map();
      answered = false;
    }
    if (m.role === "user" && m.content.length > 0) answered = true;
    if (typeof m.content === "string") return;
    m.content.forEach((b, j) => {
      // A call outside the assistant's turn vouches for nothing, and spoils its id.
      if (b.type === "tool_use" && b.id)
        calls.set(
          b.id,
          m.role !== "assistant" || calls.has(b.id) || !b.name
            ? null
            : { tool: b.name, at: `${String(i)}:${String(j)}` },
        );
      if (m.role === "user" && b.type === "tool_result" && b.tool_use_id) {
        const at = results.get(b.tool_use_id) ?? [];
        at.push(`${String(i)}:${String(j)}`);
        results.set(b.tool_use_id, at);
      }
    });
  });
  settle();
  return behind;
}

/**
 * Screen one outbound request. In `enforce` the returned request has the
 * unauthorized content replaced; in `audit` and `off` it is the input.
 */
export function screenRequest<R extends OutboundRequest>(
  request: R,
  opts: {
    mode: GateMode;
    destination: string;
    inputSources?: readonly string[];
    /**
     * Says that a result is the caller's own fixed refusal of a call it did
     * not run, so there is no source content in it whatever the tool is. It
     * must recognise the whole content, never a part. Absent: none is.
     */
    ownRefusal?: (content: unknown, tool: string) => boolean;
  },
): Screened<R> {
  if (opts.mode === "off") return { request, violations: [], blocked: false };
  const violations: Violation[] = [];
  const enforce = opts.mode === "enforce";

  const unknownDestination = !isKnownDestination(opts.destination);
  if (unknownDestination)
    violations.push({
      kind: "unknown_destination",
      tool: null,
      sources: [],
      size: sizeOf(request.messages),
    });
  const deniedInput = (opts.inputSources ?? []).filter(
    (s) => !isAuthorized(s, "external_inference", opts.destination),
  );
  if (deniedInput.length > 0)
    violations.push({
      kind: "declared_input",
      tool: null,
      sources: deniedInput,
      size: sizeOf(request.messages),
    });

  const callBehind = callsBehindResults(request.messages);
  /** Where the calls with a withheld input are. */
  const derivedCalls = new Set<string>();
  let tainted = false;
  const messages = request.messages.map((m, i): Message => {
    if (typeof m.content === "string") {
      if (m.role !== "assistant" || !tainted || m.content.length === 0) return m;
      if (m.content === WITHHELD_TEXT) return m;
      violations.push({ kind: "derived_text", tool: null, sources: [], size: m.content.length });
      return enforce ? { ...m, content: WITHHELD_TEXT } : m;
    }
    const content = m.content.flatMap((b, j): Block[] => {
      if (b.type === "tool_result") {
        const call = callBehind.get(`${String(i)}:${String(j)}`);
        const tool = call?.tool ?? null;
        if (tool !== null && opts.ownRefusal?.(b.content, tool) === true) return [b];
        const denied = tool === null ? ["unclassified"] : deniedSources(tool, opts.destination);
        const derived = call !== undefined && derivedCalls.has(call.at);
        // Only a view of this very tool, and not one behind a withheld input.
        if (tool !== null && !derived && isModelView(b.content, tool)) return [b];
        const withheld = isWithheldNotice(b.content);
        if (denied.length === 0 && !derived && !withheld) return [b];
        tainted = true;
        // A result the gate already withheld carries nothing itself.
        if (withheld) return [b];
        violations.push({
          kind: denied.length > 0 ? "tool_result" : "derived_result",
          tool,
          sources: denied,
          size: sizeOf(b.content),
        });
        const notice = denied.length > 0 ? WITHHELD_RESULT : WITHHELD_RECEIPT;
        return [enforce ? { ...b, content: notice } : b];
      }
      if (!tainted) return [b];
      if (b.type === "tool_use") {
        const holds = inputHolds(b.input);
        if (holds === "nothing") return [b];
        derivedCalls.add(`${String(i)}:${String(j)}`);
        if (holds === "stand_in") return [b];
        violations.push({
          kind: "derived_input",
          tool: b.name && Object.hasOwn(TOOL_SOURCES, b.name) ? b.name : null,
          sources: [],
          size: sizeOf(b.input),
        });
        return [enforce ? { ...b, input: WITHHELD_INPUT } : b];
      }
      if (b.type === "thinking" || b.type === "redacted_thinking") {
        // Signed, so it cannot be edited: it is left out. Everything after the
        // first restricted result goes, so the blocks kept are an unbroken run
        // from the start, over a history the gate has not changed.
        violations.push({ kind: "derived_thinking", tool: null, sources: [], size: sizeOf(b) });
        return enforce ? [] : [b];
      }
      if (
        b.type === "text" &&
        m.role === "assistant" &&
        (b.text ?? "").length > 0 &&
        b.text !== WITHHELD_TEXT
      ) {
        violations.push({
          kind: "derived_text",
          tool: null,
          sources: [],
          size: (b.text ?? "").length,
        });
        return [enforce ? { ...b, text: WITHHELD_TEXT } : b];
      }
      return [b];
    });
    // A message that held only thinking still has to hold something.
    if (content.length === 0 && m.content.length > 0)
      return { ...m, content: [{ type: "text", text: WITHHELD_TEXT }] };
    return { ...m, content };
  });

  return {
    request: enforce ? { ...request, messages } : request,
    violations,
    blocked: enforce && (unknownDestination || deniedInput.length > 0),
  };
}

/** Record violations: counts, ids and sizes only, never content. */
export function recordViolations(
  violations: readonly Violation[],
  ctx: { surface: string; destination: string; mode: GateMode },
): void {
  if (violations.length === 0) return;
  const sources = [...new Set(violations.flatMap((v) => v.sources))].sort();
  const tools = [...new Set(violations.flatMap((v) => (v.tool ? [v.tool] : [])))].sort();
  logger.warn(
    {
      gate: "inference",
      ...ctx,
      withheld: ctx.mode === "enforce",
      count: violations.length,
      kinds: [...new Set(violations.map((v) => v.kind))].sort(),
      tools,
      sources,
      size: violations.reduce((n, v) => n + v.size, 0),
    },
    "inference gate: restricted source content in an outbound request",
  );
}

/** Anything with a provider's two send methods. */
interface SendApi {
  create?: (params: never, ...rest: never[]) => unknown;
  stream?: (params: never, ...rest: never[]) => unknown;
}

/**
 * Wrap a provider client so every request it sends is screened. Works on
 * any client shaped `{ messages: { create, stream } }` and on a bare
 * `{ create }`; everything else on the client is untouched.
 */
export function guardInference<C extends object>(
  client: C,
  opts: { destination: string; inputSources?: readonly string[]; surface?: Surface },
): C {
  const screen = (params: OutboundRequest): OutboundRequest => {
    const mode = gateMode();
    if (mode === "off" || !Array.isArray(params.messages)) return params;
    const out = screenRequest(params, { mode, ...opts });
    recordViolations(out.violations, {
      surface: opts.surface ?? surfaceOf(params),
      destination: opts.destination,
      mode,
    });
    if (out.blocked) throw new InferenceBlocked(out.violations.flatMap((v) => v.sources));
    return out.request;
  };
  const wrapApi = <A extends object>(api: A): A =>
    new Proxy(api, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        if ((prop === "create" || prop === "stream") && typeof value === "function") {
          const send = value as (...args: unknown[]) => unknown;
          return (params: OutboundRequest, ...rest: unknown[]) =>
            send.call(target, screen(params), ...rest);
        }
        return value;
      },
    });
  const direct = client as SendApi;
  if (typeof direct.create === "function" || typeof direct.stream === "function")
    return wrapApi(client);
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      return prop === "messages" && typeof value === "object" && value !== null
        ? wrapApi(value)
        : value;
    },
  });
}

export { SURFACES };
