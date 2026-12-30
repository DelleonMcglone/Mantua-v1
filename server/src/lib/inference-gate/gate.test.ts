/**
 * The outbound inference gate, on synthetic fixtures only: every string
 * below is made up, and no provider is called.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import {
  INFERENCE_DESTINATIONS,
  isAuthorized,
  permissionFor,
  RECORDED_USES,
  rightsRecord,
  rightsRecords,
  USAGE_CATEGORIES,
} from "../data-sources/rights-registry.ts";
import { DATA_SOURCES, getDataSource } from "../data-sources/registry.ts";
import {
  deniedSources,
  gateMode,
  guardInference,
  InferenceBlocked,
  type Message,
  type OutboundRequest,
  screenRequest,
  surfaceOf,
  WITHHELD_RESULT,
  WITHHELD_TEXT,
} from "./gate.ts";
import { isLoopRefusal, noSuchTool, REFUSALS, refusalContent } from "../agent-infra/refusals.ts";
import { VENUE_SOURCE, venueRights } from "../market-intel/venue-rights.ts";
import { SURFACE_FILES, SURFACES, TOOL_SOURCES } from "./provenance.ts";

const SRC = resolve(import.meta.dirname, "../..");
const SECRET = "SYNTHETIC-FIXTURE: Bills 27, Dolphins 20 (made up)";
const OWN = "SYNTHETIC-FIXTURE: your wallet holds 12.00 USDC (made up)";

const use = (id: string, name: string) => ({ type: "tool_use", id, name, input: {} });
const result = (id: string, content: unknown) => ({
  type: "tool_result",
  tool_use_id: id,
  content,
});
const turn = (tool: string, content: string, answer: string): Message[] => [
  { role: "user", content: "question" },
  { role: "assistant", content: [use(`t-${tool}`, tool)] },
  { role: "user", content: [result(`t-${tool}`, content)] },
  { role: "assistant", content: [{ type: "text", text: answer }] },
];
const req = (messages: Message[]): OutboundRequest => ({ model: "m", messages, tools: [] });
const sent = (r: OutboundRequest) => JSON.stringify(r);

// ── A caller's own refusals (B4) ────────────────────────────────────────

void test("ownRefusal: passes one fixed text for one known call, and nothing without a call behind it", () => {
  const screen = (content: string, id = "t-risk_status", own = isLoopRefusal) =>
    screenRequest(
      req([
        { role: "user", content: "question" },
        { role: "assistant", content: [use("t-risk_status", "risk_status")] },
        { role: "user", content: [result(id, content)] },
      ]),
      { mode: "enforce", destination: "anthropic", ownRefusal: own },
    );
  for (const own of [...Object.values(REFUSALS), noSuchTool("risk_status")]) {
    const out = screen(refusalContent(own));
    assert.ok(sent(out.request).includes(own), own);
    assert.deepEqual(out.violations, []);
  }
  for (const other of [
    refusalContent(noSuchTool("list_games")),
    refusalContent(noSuchTool(SECRET)),
    refusalContent(`${noSuchTool("risk_status")} ${SECRET}`),
    `${refusalContent(REFUSALS.input)} `,
    JSON.stringify({ error: REFUSALS.input, more: SECRET }),
    JSON.stringify({ resultId: "R1", data: { error: REFUSALS.input } }),
  ])
    assert.deepEqual(
      (screen(other).request.messages[2]?.content as { content: unknown }[])[0]?.content,
      WITHHELD_RESULT,
      other,
    );
  // A result that names no call is never vouched for, whatever the caller would say of it.
  const asked: unknown[] = [];
  const yes = (_c: unknown, tool: string) => (asked.push(tool), true);
  assert.ok(!sent(screen(SECRET, "t-other", yes).request).includes(SECRET));
  assert.deepEqual(asked, []);
  assert.ok(
    !sent(screen(refusalContent(REFUSALS.input), "t-other").request).includes(REFUSALS.input),
  );
});

// ── The registry (E-3) ──────────────────────────────────────────────────

void test("registry: unknown source, category or destination is unverified, never authorized", () => {
  assert.equal(permissionFor("no-such-source", "display"), "unverified");
  assert.equal(
    permissionFor("espn-site-api", "external_inference", "some-new-provider"),
    "unverified",
  );
  assert.equal(permissionFor("nws", "settlement"), "unverified");
  assert.equal(isAuthorized("no-such-source", "external_inference", "anthropic"), false);
});

void test("registry: each category is authorized on its own", () => {
  // Stored and shown under the Track D4 register, and nothing follows from that.
  assert.equal(permissionFor("espn-site-api", "ingest_store"), "authorized");
  assert.equal(permissionFor("espn-site-api", "display"), "authorized");
  assert.equal(permissionFor("espn-site-api", "model_training"), "prohibited");
  assert.equal(permissionFor("espn-site-api", "settlement"), "unverified");
  assert.equal(permissionFor("espn-site-api", "evaluation"), "prohibited");
  assert.equal(permissionFor("espn-site-api", "external_inference", "anthropic"), "prohibited");
  assert.equal(permissionFor("kalshi", "simulation"), "unverified");
  // Sent to a model, and still not to be passed on.
  assert.equal(permissionFor("polymarket-intl", "external_inference", "anthropic"), "authorized");
  assert.equal(permissionFor("polymarket-intl", "redistribute"), "unverified");
  assert.equal(permissionFor("polymarket-intl", "settlement"), "unverified");
});

void test("registry: four sources are authorized for an external destination (D-204), and no other", () => {
  const cleared = DATA_SOURCES.flatMap((s) =>
    INFERENCE_DESTINATIONS.filter((d) => isAuthorized(s.id, "external_inference", d)).map(
      (d) => `${s.id} → ${d}`,
    ),
  );
  assert.deepEqual(cleared, [
    "the-odds-api → anthropic",
    "nflverse → anthropic",
    "polymarket-intl → anthropic",
    "nws → anthropic",
  ]);
  for (const s of ["espn-site-api", "sportradar-nfl", "kalshi"])
    assert.equal(permissionFor(s, "external_inference", "anthropic"), "prohibited", s);
  for (const s of ["x-api", "reddit-api"])
    assert.equal(permissionFor(s, "external_inference", "anthropic"), "unverified", s);
});

void test("registry: recorded uses name real sources and categories, and grant only on a licence that was read or the founder's decision", () => {
  const seen = new Set<string>();
  const granted: string[] = [];
  for (const u of RECORDED_USES) {
    assert.ok(getDataSource(u.source), `${u.source} is not in registry.ts`);
    assert.ok(USAGE_CATEGORIES.includes(u.category), u.category);
    if (u.permission === "authorized") {
      granted.push(`${u.source} ${u.category}`);
      assert.match(
        String(u.evidence),
        u.source === "nws"
          ? /^Licence read \d{4}-\d{2}-\d{2}: https:\/\//
          : /D-204 \(founder, 2026-12-29\)/,
      );
    }
    assert.equal(u.category === "external_inference", u.destination !== undefined, u.source);
    assert.ok(u.where.length > 0 && u.evidence, `${u.source} ${u.category}: where and evidence`);
    const k = `${u.source}|${u.category}|${u.destination ?? ""}`;
    assert.ok(!seen.has(k), `duplicate ${k}`);
    seen.add(k);
  }
  assert.deepEqual(granted.sort(), [
    "nflverse evaluation",
    "nflverse external_inference",
    "nws external_inference",
    "polymarket-intl external_inference",
    "polymarket-intl ingest_store",
    "polymarket-intl simulation",
    "the-odds-api evaluation",
    "the-odds-api external_inference",
  ]);
});

void test("registry: a record carries uses, evidence, upstream, destinations and retention", () => {
  assert.equal(rightsRecords().length, DATA_SOURCES.length);
  const espn = rightsRecord("espn-site-api");
  assert.ok(espn);
  assert.deepEqual(espn.authorizedDestinations, []);
  assert.equal(espn.retention.status, "unset");
  assert.ok(
    espn.uses.some((u) => u.category === "external_inference" && u.destination === "anthropic"),
  );
  assert.ok(espn.uses.some((u) => u.category === "ingest_store" && u.permission === "authorized"));
  assert.equal(rightsRecord("no-such-source"), undefined);
});

// ── Provenance ──────────────────────────────────────────────────────────

function toolNames(path: string): string[] {
  const abs = join(SRC, path);
  const files = statSync(abs).isDirectory()
    ? readdirSync(abs)
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
        .map((f) => join(abs, f))
    : [abs];
  return files.flatMap((f) => {
    const text = readFileSync(f, "utf8");
    return [...text.matchAll(/^\s+name: (?:"([a-z_0-9]+)"|([A-Z][A-Z0-9_]*)\b)/gm)].map((m) => {
      if (m[1]) return m[1];
      // A name held in a constant is read too; one that cannot be read is a failure, not a pass.
      const value = new RegExp(`const ${m[2]}(?:: string)? = "([a-z_0-9]+)"`).exec(text)?.[1];
      assert.ok(value, `${f}: the tool name in ${m[2]} cannot be read`);
      return value;
    });
  });
}

void test("provenance: every tool of every surface is classified", () => {
  for (const surface of SURFACES) {
    const names = SURFACE_FILES[surface].flatMap(toolNames);
    assert.ok(names.length > 0, `${surface}: no tools found`);
    for (const n of names)
      assert.ok(Object.hasOwn(TOOL_SOURCES, n), `${surface}: tool ${n} has no provenance entry`);
  }
});

void test("F-4: the venue comparison is found by the scan and carries the source of every venue the model may be given", () => {
  assert.ok(SURFACE_FILES.assistant.flatMap(toolNames).includes("compare_venue_prices"));
  const sources = TOOL_SOURCES["compare_venue_prices"] ?? [];
  assert.ok(sources.includes("the-odds-api"), "its reference price");
  // A venue is priced for the model only when its own rights allow it. One that
  // becomes usable must be listed; one that is listed must be usable.
  for (const [venue, source] of Object.entries(VENUE_SOURCE)) {
    assert.ok(source, venue);
    const { usable } = venueRights(venue, { inferenceDestination: "anthropic" });
    assert.equal(sources.includes(source), usable, venue);
  }
  assert.equal(venueRights("kalshi", { inferenceDestination: "anthropic" }).usable, false);
  assert.deepEqual(deniedSources("compare_venue_prices", "anthropic"), []);
});

void test("provenance: the decision tools carry the sources of every tool a step can run", async () => {
  const { RUNNABLE } = await import("../decisions/steps.ts");
  const { parseCode } = await import("../gate2/parsed-code.ts");
  // Read from steps.ts itself: every assistant tool it imports.
  const steps = join(SRC, "lib/decisions/steps.ts");
  const ran: string[] = [];
  for (const { spec, names, typeOnly } of parseCode(readFileSync(steps, "utf8")).loads) {
    if (typeOnly || !spec?.includes("/assistant/tools-")) continue;
    const module = (await import(resolve(steps, "..", spec))) as Partial<
      Record<string, { name: string }>
    >;
    for (const n of names) ran.push(module[n]?.name ?? `unreadable: ${n}`);
  }
  assert.equal(new Set(ran).size, RUNNABLE.length, "one tool per step");
  for (const tool of ran)
    for (const source of TOOL_SOURCES[tool] ?? [`${tool} is not classified`])
      for (const d of ["decisions", "decision_step", "open_decision"])
        assert.ok((TOOL_SOURCES[d] ?? []).includes(source), `${d}: ${source}, from ${tool}`);
});

void test("provenance: every listed source is a registry source", () => {
  for (const [tool, sources] of Object.entries(TOOL_SOURCES))
    for (const s of sources) assert.ok(getDataSource(s), `${tool}: ${s} is not in registry.ts`);
});

void test("an unclassified tool is denied; an own-records tool is not", () => {
  assert.deepEqual(deniedSources("a_tool_added_tomorrow", "anthropic"), ["unclassified"]);
  assert.deepEqual(deniedSources("get_user_wallet", "anthropic"), []);
  assert.ok(deniedSources("get_game", "anthropic").includes("espn-site-api"));
});

// ── The gate ────────────────────────────────────────────────────────────

void test("mode: only audit and enforce switch it on", () => {
  assert.equal(gateMode(undefined), "off");
  assert.equal(gateMode("1"), "off");
  assert.equal(gateMode("audit"), "audit");
  assert.equal(gateMode("enforce"), "enforce");
});

void test("off: the request is untouched and nothing is reported", () => {
  const r = req(turn("get_game", SECRET, "The Bills won."));
  const out = screenRequest(r, { mode: "off", destination: "anthropic" });
  assert.equal(out.request, r);
  assert.deepEqual(out.violations, []);
});

void test("enforce: a restricted tool result and the answer derived from it are withheld", () => {
  const r = req(turn("get_game", SECRET, `Summary: ${SECRET}`));
  const out = screenRequest(r, { mode: "enforce", destination: "anthropic" });
  assert.ok(
    !sent(out.request).includes("SYNTHETIC-FIXTURE"),
    "restricted text left in the request",
  );
  assert.ok(sent(out.request).includes("data_rights_policy"));
  assert.ok(sent(out.request).includes(WITHHELD_TEXT));
  assert.deepEqual(
    out.violations.map((v) => v.kind),
    ["tool_result", "derived_text"],
  );
  // The input is not mutated: the caller's history keeps its own copy.
  assert.ok(sent(r).includes(SECRET));
});

void test("enforce: own records pass, and the tool pairing is kept", () => {
  const r = req(turn("get_user_wallet", OWN, "You hold 12 USDC."));
  const out = screenRequest(r, { mode: "enforce", destination: "anthropic" });
  assert.deepEqual(out.violations, []);
  assert.equal(sent(out.request), sent(r));
});

void test("enforce: history, retries and string content are screened every time", () => {
  const history = [
    ...turn("mantua_daily_brief", SECRET, "Earlier brief."),
    ...turn("get_user_wallet", OWN, "plain"),
    { role: "assistant", content: `Recap of the brief: ${SECRET}` },
  ];
  const once = screenRequest(req(history), { mode: "enforce", destination: "anthropic" });
  assert.ok(!sent(once.request).includes(SECRET));
  // A retry sends the caller's original history again; it is screened again.
  const retry = screenRequest(req(history), { mode: "enforce", destination: "anthropic" });
  assert.equal(sent(retry.request), sent(once.request));
  // Screening an already screened request withholds nothing new.
  const again = screenRequest(once.request, { mode: "enforce", destination: "anthropic" });
  assert.equal(sent(again.request), sent(once.request));
});

void test("enforce: a result with no known tool call, or from an unknown tool, is withheld", () => {
  const orphan = req([{ role: "user", content: [result("nope", SECRET)] }]);
  const unknown = req(turn("a_tool_added_tomorrow", SECRET, "x"));
  for (const r of [orphan, unknown]) {
    const out = screenRequest(r, { mode: "enforce", destination: "anthropic" });
    assert.ok(!sent(out.request).includes(SECRET));
    assert.deepEqual(out.violations[0]?.sources, ["unclassified"]);
  }
});

// ── F-1: a result belongs to one call, in the turn right before it ─────

const enforce = (messages: Message[]) =>
  screenRequest(req(messages), { mode: "enforce", destination: "anthropic" });

void test("F-1: an id shared by two calls names neither, in both orders", () => {
  for (const names of [
    ["get_game", "get_user_wallet"],
    ["get_user_wallet", "get_game"],
    ["get_game", "get_game", "get_user_wallet"],
  ]) {
    const out = enforce([
      { role: "assistant", content: names.map((n) => use("same", n)) },
      { role: "user", content: [result("same", SECRET)] },
    ]);
    assert.ok(!sent(out.request).includes(SECRET), names.join(" then "));
    assert.deepEqual(out.violations[0]?.sources, ["unclassified"]);
  }
});

void test("F-1: two results under one id are both withheld", () => {
  const out = enforce([
    { role: "assistant", content: [use("a", "get_user_wallet")] },
    { role: "user", content: [result("a", OWN), result("a", SECRET)] },
  ]);
  assert.ok(!sent(out.request).includes("SYNTHETIC-FIXTURE"));
  assert.equal(out.violations.length, 2);
});

void test("F-1: an id reused in a later turn is read in its own turn", () => {
  const messages: Message[] = [
    { role: "assistant", content: [use("a", "get_game")] },
    { role: "user", content: [result("a", SECRET)] },
    { role: "assistant", content: [use("a", "get_user_wallet")] },
    { role: "user", content: [result("a", OWN)] },
  ];
  const out = enforce(messages);
  assert.ok(!sent(out.request).includes(SECRET));
  assert.ok(sent(out.request).includes(OWN), "the later turn's own record is kept");
  const reversed = enforce([...messages.slice(2), ...messages.slice(0, 2)]);
  assert.ok(!sent(reversed.request).includes(SECRET));
  assert.ok(sent(reversed.request).includes(OWN));
});

void test("F-1: a call elsewhere in the request does not vouch for a result", () => {
  const wallet: Message = { role: "assistant", content: [use("a", "get_user_wallet")] };
  const secret: Message = { role: "user", content: [result("a", SECRET)] };
  const cases: Record<string, Message[]> = {
    "an earlier turn": [
      wallet,
      { role: "user", content: "hi" },
      { role: "assistant", content: "ok" },
      secret,
    ],
    "a later turn": [secret, wallet],
    "a call written by the user": [
      { role: "user", content: [use("a", "get_user_wallet")] },
      secret,
    ],
    "a result in the assistant's turn": [
      { role: "assistant", content: [use("a", "get_user_wallet"), result("a", SECRET)] },
    ],
    "a second call written by the user": [
      wallet,
      { role: "user", content: [use("a", "get_game"), result("a", SECRET)] },
    ],
    "a second call in a system message": [
      wallet,
      { role: "system", content: [use("a", "get_game")] },
      secret,
    ],
    "one turn split by an empty message": [
      { role: "assistant", content: [use("a", "get_game")] },
      { role: "user", content: [] },
      wallet,
      secret,
    ],
    "one turn after a user message": [
      { role: "user", content: "hi" },
      { role: "assistant", content: [use("a", "get_game")] },
      wallet,
      secret,
    ],
    "one turn split by a system message": [
      { role: "assistant", content: [use("a", "get_game")] },
      { role: "system", content: "x" },
      wallet,
      secret,
    ],
    "another turn's id": [wallet, { role: "user", content: [result("b", SECRET)] }],
  };
  for (const [name, messages] of Object.entries(cases)) {
    const out = enforce(messages);
    assert.ok(!sent(out.request).includes(SECRET), name);
    assert.deepEqual(out.violations[0]?.sources, ["unclassified"], name);
  }
});

void test("F-1: one turn split over several messages still pairs its results", () => {
  const out = enforce([
    { role: "assistant", content: [use("a", "get_user_wallet")] },
    { role: "assistant", content: [use("b", "get_portfolio")] },
    { role: "user", content: [result("b", OWN)] },
    { role: "user", content: [{ type: "text", text: "and" }, result("a", OWN)] },
  ]);
  assert.deepEqual(out.violations, []);
});

void test("enforce: structured tool results are withheld whole", () => {
  const r = req([
    { role: "assistant", content: [use("a", "get_standings")] },
    { role: "user", content: [result("a", [{ type: "text", text: SECRET }])] },
  ]);
  const out = screenRequest(r, { mode: "enforce", destination: "anthropic" });
  assert.ok(!sent(out.request).includes(SECRET));
  const block = (out.request.messages[1]?.content as { content: unknown }[])[0];
  assert.equal(block.content, WITHHELD_RESULT);
});

void test("audit: reports the same violations and sends the request unchanged", () => {
  const r = req(turn("get_game", SECRET, `Summary: ${SECRET}`));
  const audit = screenRequest(r, { mode: "audit", destination: "anthropic" });
  const enforce = screenRequest(r, { mode: "enforce", destination: "anthropic" });
  assert.equal(audit.request, r);
  assert.deepEqual(audit.violations, enforce.violations);
  assert.equal(audit.blocked, false);
});

void test("violations never hold content", () => {
  const out = screenRequest(req(turn("get_game", SECRET, `Summary: ${SECRET}`)), {
    mode: "audit",
    destination: "anthropic",
  });
  assert.ok(out.violations.length > 0);
  assert.ok(!JSON.stringify(out.violations).includes("SYNTHETIC"));
  assert.ok(out.violations.every((v) => v.size > 0));
});

void test("declared input sources block the request in enforce, and only report in audit", () => {
  const r = req([{ role: "user", content: `Context: ${SECRET}` }]);
  const opts = { destination: "anthropic", inputSources: ["nflverse", "espn-site-api"] };
  assert.equal(screenRequest(r, { mode: "enforce", ...opts }).blocked, true);
  const audit = screenRequest(r, { mode: "audit", ...opts });
  assert.equal(audit.blocked, false);
  assert.equal(audit.violations[0]?.kind, "declared_input");
  assert.deepEqual(audit.violations[0].sources, ["espn-site-api"], "the cleared one is not named");
});

void test("a new destination is denied for everything", () => {
  const r = req(turn("get_game", SECRET, "x"));
  const out = screenRequest(r, { mode: "enforce", destination: "some-new-provider" });
  assert.ok(!sent(out.request).includes(SECRET));
});

void test("surfaceOf reads the surface from the tools offered", () => {
  const withTools = (...names: string[]) => ({
    messages: [],
    tools: names.map((name) => ({ name })),
  });
  assert.equal(surfaceOf(withTools("mantua_get_market", "send")), "sports_agent");
  assert.equal(surfaceOf(withTools("get_league_schedule")), "home_chat");
  assert.equal(surfaceOf(withTools("list_source_records")), "research");
  assert.equal(surfaceOf(withTools("search_help")), "support");
  assert.equal(surfaceOf(withTools("expected_value")), "assistant");
  assert.equal(surfaceOf(withTools("something_else")), "unknown");
});

// ── The client wrapper ──────────────────────────────────────────────────

function fakeClient() {
  const seen: OutboundRequest[] = [];
  return {
    seen,
    client: {
      apiKey: "not-a-key",
      messages: {
        create: (p: OutboundRequest) => (seen.push(p), Promise.resolve({ ok: true })),
        stream: (p: OutboundRequest, extra?: string) => (seen.push(p), { extra }),
      },
    },
  };
}

function withMode<T>(mode: string | undefined, run: () => T): T {
  const before = process.env["INFERENCE_GATE"];
  if (mode === undefined) delete process.env["INFERENCE_GATE"];
  else process.env["INFERENCE_GATE"] = mode;
  try {
    return run();
  } finally {
    if (before === undefined) delete process.env["INFERENCE_GATE"];
    else process.env["INFERENCE_GATE"] = before;
  }
}

void test("wrapper: off by default; enforce screens create and stream; other members pass through", () => {
  const { client, seen } = fakeClient();
  const guarded = guardInference(client, { destination: "anthropic" });
  const r = req(turn("get_game", SECRET, "x"));
  assert.equal(guarded.apiKey, "not-a-key");

  withMode(undefined, () => void guarded.messages.create(r));
  assert.equal(seen.at(-1), r);

  withMode("audit", () => void guarded.messages.create(r));
  assert.equal(seen.at(-1), r);

  withMode("enforce", () => {
    void guarded.messages.create(r);
    assert.ok(!sent(seen.at(-1) as OutboundRequest).includes(SECRET));
    const s = guarded.messages.stream(r, "kept");
    assert.ok(!sent(seen.at(-1) as OutboundRequest).includes(SECRET));
    assert.equal(s.extra, "kept");
  });
});

void test("wrapper: a bare { create } client is screened too, and a blocked request is never sent", () => {
  const seen: OutboundRequest[] = [];
  const bare = { create: (p: OutboundRequest) => (seen.push(p), Promise.resolve(1)) };
  const guarded = guardInference(bare, {
    destination: "anthropic",
    inputSources: ["nflverse", "espn-site-api"],
  });
  withMode("enforce", () => {
    assert.throws(
      () => void guarded.create(req([{ role: "user", content: SECRET }])),
      InferenceBlocked,
    );
  });
  assert.equal(seen.length, 0);
  const plain = guardInference(bare, { destination: "anthropic" });
  withMode("enforce", () => void plain.create(req(turn("get_game", SECRET, "x"))));
  assert.ok(!sent(seen[0]).includes(SECRET));
});

// ── The boundary ────────────────────────────────────────────────────────

/** Scripts that only ever send synthetic fixtures, with the reason. */
const EXEMPT: Readonly<Record<string, string>> = {
  "scripts/chat-redteam.ts": "red-team harness: planted synthetic tool results, no source data",
};

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return tsFiles(p);
    return f.endsWith(".ts") && !f.endsWith(".test.ts") ? [p] : [];
  });
}

void test("boundary: every provider client created in src is wrapped by the gate", () => {
  const creators = tsFiles(SRC).filter((f) => /new Anthropic\(/.test(readFileSync(f, "utf8")));
  assert.ok(creators.length >= 4, "expected the known client creation points");
  for (const f of creators) {
    const rel = f.slice(SRC.length + 1);
    if (Object.hasOwn(EXEMPT, rel)) continue;
    const text = readFileSync(f, "utf8");
    const made = [...text.matchAll(/new Anthropic\(/g)].length;
    const guarded = [...text.matchAll(/guardInference\(\s*new Anthropic\(/g)].length;
    assert.equal(guarded, made, `${rel}: a provider client is created outside the gate`);
  }
});

void test("boundary: no other provider SDK or direct provider call exists", () => {
  const hits = tsFiles(SRC).filter((f) =>
    /from "(openai|@google\/generative-ai|ai|@ai-sdk\/[a-z-]+|cohere-ai)"|api\.(anthropic|openai)\.com|openrouter\.ai/.test(
      readFileSync(f, "utf8"),
    ),
  );
  assert.deepEqual(
    hits.map((f) => f.slice(SRC.length + 1)).filter((f) => !f.startsWith("lib/data-sources/hosts")),
    [],
  );
});
