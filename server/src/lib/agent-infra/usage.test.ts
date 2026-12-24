/** Model usage records (plan section 10, A9) without a database. No provider is called. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { z } from "zod";
import { getTableColumns } from "drizzle-orm";
import { modelUsage } from "../../db/schema/model-usage.ts";
import { createGatedModel, type GatedModel } from "./gated-model.ts";
import { MODEL_PRICES, priceBook, priceCall } from "./model-prices.ts";
import { ProviderError } from "./provider.ts";
import { type NeutralTool, runTurn } from "./tool-loop.ts";
import {
  FULL_COST,
  FULL_USAGE,
  memoryRecorder,
  namesAPerson,
  MODEL,
  NOON,
  PLANTED,
  reply,
  request,
  throwing,
  told,
} from "./usage-fake.ts";
import { MAX_TOKENS, USAGE_SURFACES, type UsageRow } from "./usage-record.ts";
import { DEFAULT_MAX_WAIT_MS, MAX_WAIT_LIMIT_MS, type UsageRecorder } from "./usage-recorder.ts";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const WALLET = `0x${"ab".repeat(20)}`;
const modelOver = (step: unknown, usage: UsageRecorder): GatedModel =>
  createGatedModel({ primary: told("primary", [step]), usage });
async function rowOf(step: unknown): Promise<UsageRow> {
  const m = memoryRecorder();
  await modelOver(step, m.recorder).complete(request());
  assert.equal(m.rows.length, 1);
  assert.deepEqual(m.logs, []);
  return m.rows[0] ?? assert.fail();
}

void test("an answered call leaves one complete, exactly priced record", async () => {
  const { callId, requestId, ...rest } = await rowOf(reply());
  for (const id of [callId, requestId]) assert.match(id, V4);
  assert.notEqual(callId, requestId);
  assert.deepEqual(rest, {
    calledAt: new Date(NOON),
    surface: "eval",
    provider: "primary",
    model: MODEL,
    outcome: "ok",
    failureKind: null,
    usageStatus: "reported",
    ...FULL_USAGE,
    priceVersion: "anthropic-2026-12-24",
    costUsd: FULL_COST,
  });
});

void test("a refused call, and a call that failed after tokens were billed, are recorded and priced", async () => {
  const refused = await rowOf(reply({ stop: "refusal" }));
  assert.deepEqual(
    [refused.outcome, refused.failureKind, refused.costUsd],
    ["refused", null, FULL_COST],
  );
  const late = await rowOf(
    throwing(new ProviderError("primary", "outage", { usage: { ...FULL_USAGE }, model: MODEL })),
  );
  assert.deepEqual(
    [late.outcome, late.failureKind, late.usageStatus, late.costUsd],
    ["failed", "outage", "reported", FULL_COST],
  );
  const plain = await rowOf(throwing({ status: 429 }));
  assert.deepEqual(
    [plain.outcome, plain.failureKind, plain.usageStatus, plain.model, plain.costUsd],
    ["failed", "rate_limited", "missing", null, null],
  );
});

void test("an answer that cannot be read as one is a failed call", async () => {
  for (const step of [
    null,
    "text",
    reply({ stop: "other" }),
    reply({ text: 1 }),
    reply({ toolCalls: {} }),
  ]) {
    const row = await rowOf(step);
    assert.deepEqual([row.outcome, row.failureKind], ["failed", "malformed_response"]);
  }
});

void test("a failover leaves one record per attempt; a request that was never sent leaves none", async () => {
  const m = memoryRecorder();
  const down = told("first", [throwing({ status: 503 })]);
  const second = told("second", [reply()]);
  const model = createGatedModel({
    primary: down,
    failover: [second],
    approvedFailover: ["second"],
    usage: m.recorder,
  });
  assert.equal((await model.complete(request())).ok, true);
  assert.deepEqual(
    m.rows.map((r) => [r.provider, r.outcome]),
    [
      ["first", "failed"],
      ["second", "ok"],
    ],
  );
  assert.equal(new Set(m.rows.map((r) => r.callId)).size, 2);
  assert.equal(new Set(m.rows.map((r) => r.requestId)).size, 1);

  const unsent = memoryRecorder();
  const never = told("p", [reply()]);
  const blocked = [
    createGatedModel({ primary: never, approvedDestinations: [], usage: unsent.recorder }),
    createGatedModel({ primary: never, inputSources: ["sportradar"], usage: unsent.recorder }),
  ];
  for (const b of blocked) assert.equal((await b.complete(request())).ok, false);
  const pinned = createGatedModel({ primary: never, usage: unsent.recorder });
  assert.equal((await pinned.complete(request(), { destination: "elsewhere" })).ok, false);
  assert.deepEqual([never.calls, unsent.rows.length], [0, 0]);
});

void test("an unusable count keeps the record, says so, and leaves it unpriced", async () => {
  const cases: [unknown, string][] = [
    [NaN, "malformed"],
    [Infinity, "malformed"],
    [-1, "malformed"],
    [1.5, "malformed"],
    [MAX_TOKENS + 1, "malformed"],
    ["12", "malformed"],
    [12n, "malformed"],
    [PLANTED.usage, "malformed"],
    [undefined, "missing"],
    [null, "missing"],
  ];
  for (const key of Object.keys(FULL_USAGE) as (keyof typeof FULL_USAGE)[])
    for (const [bad, status] of cases) {
      const row = await rowOf(reply({ usage: { ...FULL_USAGE, [key]: bad } }));
      assert.deepEqual(
        [row.outcome, row.usageStatus, row[key], row.costUsd, row.priceVersion],
        ["ok", status, null, null, null],
      );
      const other = key === "inputTokens" ? "outputTokens" : "inputTokens";
      assert.equal(row[other], FULL_USAGE[other]);
    }
  for (const [usage, status] of [
    [undefined, "missing"],
    [null, "missing"],
    ["many", "malformed"],
    [7, "malformed"],
  ] as const)
    assert.equal((await rowOf(reply({ usage }))).usageStatus, status);
  const most = await rowOf(reply({ usage: { ...FULL_USAGE, inputTokens: 1_000_000_000 } }));
  assert.deepEqual([most.usageStatus, most.inputTokens], ["reported", 1_000_000_000]);
  const zero = await rowOf(reply({ usage: { ...FULL_USAGE, inputTokens: -0 } }));
  assert.ok(Object.is(zero.inputTokens, 0));
});

void test("reading a response runs no accessor and asks no Proxy, so the turn reads what it would have", async () => {
  let reads = 0;
  const counted = {
    ...FULL_USAGE,
    get inputTokens() {
      reads += 1;
      return 5;
    },
  };
  assert.equal((await rowOf(reply({ usage: counted }))).usageStatus, "malformed");
  const proxy = new Proxy(reply(), {
    getOwnPropertyDescriptor: () => {
      reads += 1;
      return undefined;
    },
  });
  // A promise resolving to the proxy looks up `then`; only descriptor reads would be the recorder's.
  assert.equal((await rowOf(proxy)).failureKind, "malformed_response");
  assert.equal(reads, 0);
});

void test("a model or provider name is kept only as a short identifier", async () => {
  for (const model of [
    PLANTED.model,
    WALLET,
    "someone@example.com",
    "",
    "x".repeat(65),
    "a\nb",
    5,
    undefined,
  ]) {
    const row = await rowOf(reply({ model }));
    assert.deepEqual([row.model, row.costUsd], [null, null]);
  }
  const m = memoryRecorder();
  const odd = createGatedModel({ primary: told("not an id", [reply()]), usage: m.recorder });
  await odd.complete(request());
  assert.equal(m.rows[0]?.provider, "unrecognised");
});

void test("prices: the version in force at the call, exact, and never zero for an unknown", () => {
  const price = (input: string) => ({
    input,
    output: "20",
    cacheRead: "0.20",
    cacheWrite5m: "5",
    cacheWrite1h: "8",
  });
  const version = (name: string, effectiveFrom: string, input: string) => ({
    version: name,
    effectiveFrom,
    retrievedOn: "2026-12-24",
    source: "https://example.com/prices",
    models: { m: price(input) },
  });
  const v1 = version("v1", "2026-01-01T00:00:00Z", "4");
  const v2 = version("v2", "2026-02-01T00:00:00Z", "0.000001");
  const doc = (versions: unknown[]) => ({ destination: "d", note: "", versions });
  const book = priceBook([doc([v1, v2])]);
  const one = { input: 1, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 };
  const at = (iso: string, model = "m", destination = "d") =>
    priceCall({ destination, model, calledAtMs: Date.parse(iso) }, one, book);
  assert.deepEqual(at("2026-01-31T23:59:59.999Z"), {
    priceVersion: "v1",
    costUsd: "0.000004000000",
  });
  assert.deepEqual(at("2026-02-01T00:00:00Z"), { priceVersion: "v2", costUsd: "0.000000000001" });
  assert.equal(at("2025-12-31T23:59:59Z"), null);
  assert.equal(at("2026-02-01T00:00:00Z", "constructor"), null);
  assert.equal(at("2026-02-01T00:00:00Z", "m", "other"), null);
  const most = {
    input: MAX_TOKENS,
    output: MAX_TOKENS,
    cacheRead: 1,
    cacheWrite5m: 1,
    cacheWrite1h: 1,
  };
  assert.equal(
    priceCall(
      { destination: "d", model: "m", calledAtMs: Date.parse("2026-01-02T00:00:00Z") },
      most,
      book,
    )?.costUsd,
    "24000.000013200000",
  );
  assert.throws(() => priceBook([doc([v2, v1])]), /oldest first/);
  assert.throws(() => priceBook([doc([v1, { ...v2, version: "v1" }])]), /used twice/);
  assert.throws(() => priceBook([doc([v1]), doc([v2])]), /one destination/);
  assert.throws(() => priceBook([doc([version("v1", "2026-01-01T00:00:00Z", "-4")])]));
  const sameStart = { ...v2, effectiveFrom: v1.effectiveFrom };
  assert.throws(() => priceBook([doc([v1, sameStart])]), /oldest first/);
  // A name no record can hold would never be used, and an empty list would price nothing.
  for (const name of ["", "two words", "4-model", "x".repeat(65)])
    assert.throws(() => priceBook([doc([{ ...v1, models: { [name]: price("4") } }])]), name);
  assert.throws(() => priceBook([doc([{ ...v1, models: {} }])]), /lists no model/);
});

void test("the committed prices cover every model the code calls, as published", () => {
  // Per million of each kind: input, output, cache read, 5-minute and 1-hour cache write.
  const million = (kind: string) => ({
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite5m: 0,
    cacheWrite1h: 0,
    [kind]: 1_000_000,
  });
  const listed = (model: string) =>
    ["input", "output", "cacheRead", "cacheWrite5m", "cacheWrite1h"].map((k) =>
      Number(
        priceCall({ destination: "anthropic", model, calledAtMs: NOON }, million(k), MODEL_PRICES)
          ?.costUsd,
      ),
    );
  assert.deepEqual(listed("claude-opus-5-5"), [4, 20, 0.2, 5, 8]);
  assert.deepEqual(listed("claude-opus-5"), [5, 25, 0.5, 6.25, 10]);
  assert.deepEqual(listed("claude-opus-4-8"), [5, 25, 0.5, 6.25, 10]);
});

void test("a write that fails is retried under the same id, then logged and alerted once; the turn is unchanged", async () => {
  const steps = () => [throwing({ status: 503 }), reply()];
  const plain = await createGatedModel({ primary: told("p", [reply()]) }).complete(request());

  const seen: string[] = [];
  const flaky = memoryRecorder({
    write: (row) => {
      seen.push(row.callId);
      return seen.length === 1 ? Promise.reject(new Error("dropped")) : Promise.resolve();
    },
  });
  await modelOver(reply(), flaky.recorder).complete(request());
  assert.deepEqual([new Set(seen).size, seen.length, flaky.logs.length], [1, 2, 0]);

  const dead = memoryRecorder({
    write: () => Promise.reject(Object.assign(new Error(PLANTED.database), { code: "ECONNRESET" })),
  });
  const model = createGatedModel({
    primary: told("p", [reply(), ...steps()]),
    usage: dead.recorder,
  });
  assert.deepEqual(await model.complete(request()), plain);
  assert.equal((await model.complete(request())).ok, false);
  await model.complete(request());
  assert.equal(dead.alerts(), 1);
  assert.equal(dead.logs.length, 3);
  assert.deepEqual(dead.logs[0], {
    event: "model_usage_write_failed",
    reason: "error",
    diagnostic: { name: "Error", status: null, code: "ECONNRESET" },
  });
});

void test("a store that never answers costs the request its waiting limit once, not once per call", async () => {
  let writes = 0;
  const hung = memoryRecorder({
    maxWaitMs: 40,
    write: () => {
      writes += 1;
      return new Promise(() => undefined);
    },
    alert: () => new Promise(() => undefined),
  });
  const model = createGatedModel({
    primary: told(
      "p",
      Array.from({ length: 20 }, () => reply()),
    ),
    usage: hung.recorder,
  });
  const started = performance.now();
  for (let i = 0; i < 20; i += 1) assert.equal((await model.complete(request())).ok, true);
  assert.ok(performance.now() - started < 700, "waited once");
  assert.equal(writes, 20);
  // Every record that is not known to be stored is in the log, once.
  assert.deepEqual(
    hung.logs.map((l) => l.reason),
    ["timeout", ...Array.from({ length: 19 }, () => "not_waited")],
  );
});

const never = () => new Promise<never>(() => undefined);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Ends a call through the recorder alone. @returns how long the request was held */
async function held(recorder: UsageRecorder): Promise<number> {
  const started = performance.now();
  await recorder.begin("p", "anthropic").answered(reply());
  return performance.now() - started;
}

void test("waiting adds up over the calls of a request", async () => {
  const slow = memoryRecorder({ maxWaitMs: 100, write: () => sleep(40) });
  let total = 0;
  for (let i = 0; i < 10; i += 1) total += await held(slow.recorder);
  assert.ok(total < 250, `ten writes of 40 ms held the request for ${String(total)} ms`);
  assert.ok(slow.logs.length >= 7);
});

void test("calls that overlap share one allowance of wall time", async () => {
  // The second starts when most of the time is gone, so it gets only the rest.
  const hung = memoryRecorder({ maxWaitMs: 400, write: never, alert: never });
  const started = performance.now();
  const first = held(hung.recorder);
  await sleep(300);
  await Promise.all([first, held(hung.recorder)]);
  const both = performance.now() - started;
  assert.ok(both < 600, `held for ${String(both)} ms`);

  // Waits at the same moment are counted once: 5 x 60 ms together is 60 ms, not 300.
  const slow = memoryRecorder({ maxWaitMs: 250, write: () => sleep(60) });
  await Promise.all(Array.from({ length: 5 }, () => held(slow.recorder)));
  await held(slow.recorder);
  assert.deepEqual(slow.logs, []);
});

void test("the waiting limit: 2 seconds unless told otherwise, never unusable or over the maximum", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.deepEqual([DEFAULT_MAX_WAIT_MS, MAX_WAIT_LIMIT_MS], [2_000, 10_000]);
  const limits: [number | undefined, number][] = [
    [undefined, 2_000],
    [NaN, 2_000],
    [Infinity, 2_000],
    [-1, 2_000],
    [500, 500],
    [1e12, 10_000],
  ];
  for (const [asked, limit] of limits) {
    const m = memoryRecorder({
      write: never,
      ...(asked === undefined ? {} : { maxWaitMs: asked }),
    });
    let done = false;
    const end = m.recorder
      .begin("p", "anthropic")
      .answered(reply())
      .then(() => {
        done = true;
      });
    t.mock.timers.tick(limit - 1);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    assert.equal(done, false, `${String(asked)} waited less than ${String(limit)}`);
    t.mock.timers.tick(1);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    assert.equal(done, true, `${String(asked)} waited more than ${String(limit)}`);
    await end;
  }
  const none = memoryRecorder({ maxWaitMs: 0, write: never });
  await none.recorder.begin("p", "anthropic").answered(reply());
  assert.equal(none.logs[0]?.reason, "not_waited");
});

void test("a write that is stored leaves no timer behind", async () => {
  const timers = () => process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;
  const before = timers();
  await held(memoryRecorder().recorder);
  assert.equal(timers(), before);
});

void test("the time recorded and priced is the one at the start of the call", async () => {
  let now = NOON;
  const m = memoryRecorder({ now: () => now });
  const slow = () => {
    now += 86_400_000;
    return reply();
  };
  await modelOver(slow, m.recorder).complete(request());
  assert.deepEqual(m.rows[0]?.calledAt, new Date(NOON));
});

void test("no lost record is silent: each leaves one line, with no text of the error", async () => {
  const boom = (): never => {
    throw new Error(PLANTED.database);
  };
  const unreadable = Object.defineProperty({}, "name", { get: boom });
  const cases: [string, Parameters<typeof memoryRecorder>[0], string][] = [
    ["a clock that throws", { now: boom }, "error"],
    ["a clock that is no number", { now: () => NaN }, "error"],
    [
      "a clock that rejects",
      { now: () => Promise.reject(new Error("x")) as unknown as number },
      "error",
    ],
    ["a write that throws", { write: boom }, "error"],
    [
      "an error that cannot be read",
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      { write: () => Promise.reject(unreadable) },
      "error",
    ],
    [
      "a write that fails after it was given up on",
      { maxWaitMs: 5, write: () => sleep(20).then(boom) },
      "timeout",
    ],
    ["a write that never ends", { maxWaitMs: 5, write: never }, "timeout"],
    ["a write that never ends, not waited for", { maxWaitMs: 0, write: never }, "not_waited"],
  ];
  for (const [what, over, reason] of cases) {
    const m = memoryRecorder(over);
    assert.equal((await modelOver(reply(), m.recorder).complete(request())).ok, true, what);
    await sleep(60);
    assert.deepEqual(
      m.logs.map((l) => [l.event, l.reason]),
      [["model_usage_write_failed", reason]],
      what,
    );
    assert.ok(!JSON.stringify(m.logs).includes("PLANTED"), what);
  }
  // An unreadable error from the provider itself: still an ordinary failed call, and recorded.
  const row = await rowOf(throwing(unreadable));
  assert.deepEqual([row.outcome, row.failureKind], ["failed", "unknown"]);
});

void test("nothing the recorder is given can cause an unhandled rejection", async () => {
  const seen: unknown[] = [];
  const note = (e: unknown) => seen.push(e);
  process.on("unhandledRejection", note);
  try {
    const rejects = () => Promise.reject(new Error("boom"));
    const later = () => sleep(10).then(rejects);
    for (const bad of [rejects, later])
      for (const maxWaitMs of [0, 5, 100]) {
        const parts = [
          { write: bad, alert: bad, log: bad },
          { now: bad as unknown as () => number, log: bad },
          { write: never, alert: bad, log: bad },
        ];
        for (const over of parts) await held(memoryRecorder({ ...over, maxWaitMs }).recorder);
      }
    await sleep(80);
  } finally {
    process.off("unhandledRejection", note);
  }
  assert.deepEqual(seen, []);
});

void test("a slow store that keeps every record logs what was not waited for and raises no alert", async () => {
  let stored = 0;
  const slow = memoryRecorder({
    maxWaitMs: 200,
    write: async () => {
      await sleep(30);
      stored += 1;
    },
  });
  for (let i = 0; i < 20; i += 1) await held(slow.recorder);
  await sleep(60);
  assert.equal(stored, 20);
  assert.ok(slow.logs.some((l) => l.reason === "not_waited"));
  assert.equal(slow.alerts(), 0);
});

void test("a write that was not waited for and then fails asks for the alert, with no second line", async () => {
  const seen: unknown[] = [];
  const note = (e: unknown) => seen.push(e);
  process.on("unhandledRejection", note);
  try {
    let fails = false;
    const m = memoryRecorder({
      maxWaitMs: 0,
      write: () =>
        sleep(10).then(() => {
          if (fails) throw new Error("down");
        }),
    });
    await held(m.recorder);
    await sleep(40);
    assert.equal(m.alerts(), 0);
    fails = true;
    await held(m.recorder);
    assert.equal(m.alerts(), 0);
    await sleep(80);
    assert.equal(m.alerts(), 1);
    assert.deepEqual(
      m.logs.map((l) => [l.event, l.reason]),
      Array.from({ length: 2 }, () => ["model_usage_write_failed", "not_waited"]),
    );
  } finally {
    process.off("unhandledRejection", note);
  }
  assert.deepEqual(seen, []);
});

void test("a store that does not answer within the allowance raises the alert", async () => {
  const m = memoryRecorder({ maxWaitMs: 20, write: never });
  await held(m.recorder);
  await held(m.recorder);
  assert.equal(m.alerts(), 1);
});

void test("a hung write raises the alert when it had at least half of the allowance, and not when it had less", async (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pass = async (ms: number) => {
    clock += ms;
    t.mock.timers.tick(ms);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  };
  for (const [used, alerts] of [
    [400, 1],
    [500, 1],
    [501, 0],
    [600, 0],
  ] as const) {
    let finish = (): void => undefined;
    let writes = 0;
    const m = memoryRecorder({
      maxWaitMs: 1_000,
      write: () => {
        writes += 1;
        return writes > 1 ? never() : new Promise<void>((resolve) => (finish = resolve));
      },
    });
    const first = m.recorder.begin("p", "anthropic").answered(reply());
    await pass(used);
    finish();
    await first;
    const second = m.recorder.begin("p", "anthropic").answered(reply());
    await pass(1_000 - used);
    await second;
    assert.deepEqual(
      [m.logs.map((l) => l.reason), m.alerts()],
      [["timeout"], alerts],
      String(used),
    );
  }
});

void test("an alert that another run holds is asked for again at the next lost record", async () => {
  const answers = [false, true, true];
  let asked = 0;
  const m = memoryRecorder({
    write: () => Promise.reject(new Error("down")),
    alert: () => Promise.resolve(answers[asked++] ?? assert.fail()),
  });
  for (let i = 0; i < 4; i += 1) await held(m.recorder);
  assert.equal(asked, 2);
});

void test("a recorder, log or alert that throws changes nothing", async () => {
  const boom = (): never => {
    throw new Error("boom");
  };
  const broken: UsageRecorder[] = [
    { begin: boom },
    { begin: () => ({ answered: boom, failed: boom }) },
    memoryRecorder({ write: boom, alert: boom, log: boom }).recorder,
    memoryRecorder({ now: boom }).recorder,
  ];
  for (const usage of broken) {
    assert.equal((await modelOver(reply(), usage).complete(request())).ok, true);
    const failed = await modelOver(throwing({ status: 429 }), usage).complete(request());
    assert.equal(failed.ok ? null : failed.code, "provider_rate_limited");
  }
});

void test("the recorder makes a new random request id each time and takes none from its caller", async () => {
  const given = {
    surface: "eval" as const,
    requestId: PLANTED.message,
    userId: "someone@example.com",
  };
  const ids = new Set<string>();
  for (let i = 0; i < 3; i += 1) {
    // Fields the options do not have, as an untyped caller might pass them.
    const m = memoryRecorder({ ...given });
    await modelOver(reply(), m.recorder).complete(request());
    ids.add(m.rows[0]?.requestId ?? "");
    assert.ok(!/PLANTED|example/.test(JSON.stringify([m.rows, m.logs])));
  }
  assert.equal(ids.size, 3);
  for (const id of ids) assert.match(id, V4);
});

void test("a whole turn: one record per round, and no planted text in any record or log line", async () => {
  const tool: NeutralTool = {
    name: "synthetic_lookup",
    description: "a made-up lookup",
    kind: "read",
    input: z.object({ q: z.string() }),
    run: () => Promise.resolve({ note: PLANTED.toolOutput }),
  };
  const call = { id: "c1", name: tool.name, input: { q: PLANTED.toolInput } };
  const steps = () => [
    reply({ stop: "tool_calls", toolCalls: [call], usage: { inputTokens: PLANTED.usage } }),
    reply({ model: PLANTED.model }),
    throwing(
      Object.assign(new Error(PLANTED.error), {
        status: 500,
        error: { message: PLANTED.error },
        usage: { inputTokens: 3, note: PLANTED.error },
        model: PLANTED.error,
      }),
    ),
  ];
  const turn = { tools: [tool], system: PLANTED.system, message: PLANTED.message };
  const m = memoryRecorder({
    write: (row) => {
      m.rows.push(row);
      return Promise.reject(new Error(PLANTED.database));
    },
  });
  const recorded = createGatedModel({ primary: told("p", steps()), usage: m.recorder });
  const bare = createGatedModel({ primary: told("p", steps()) });
  assert.deepEqual(
    await runTurn({ ...turn, model: recorded }),
    await runTurn({ ...turn, model: bare }),
  );
  await recorded.complete(request());
  const made = [...new Map(m.rows.map((r) => [r.callId, r])).values()];
  assert.deepEqual(
    made.map((r) => [r.outcome, r.usageStatus, r.inputTokens]),
    [
      ["ok", "malformed", null],
      ["ok", "reported", FULL_USAGE.inputTokens],
      ["failed", "missing", 3],
    ],
  );
  const kept = JSON.stringify([m.rows, m.logs]);
  assert.ok(kept.includes("model_usage_write_failed"));
  assert.ok(!kept.includes("PLANTED"), kept);
});

void test("the table's columns are these and no others, and none names a person", () => {
  for (const c of Object.values(getTableColumns(modelUsage)))
    assert.ok(!namesAPerson(c.name), c.name);
  const columns = Object.values(getTableColumns(modelUsage)).map(
    (c) => `${c.name} ${c.getSQLType()}`,
  );
  assert.deepEqual(columns, [
    "call_id uuid",
    "request_id uuid",
    "called_at timestamp (3) with time zone",
    "surface varchar(16)",
    "provider varchar(40)",
    "model varchar(64)",
    "outcome varchar(8)",
    "failure_kind varchar(20)",
    "usage_status varchar(10)",
    "input_tokens bigint",
    "output_tokens bigint",
    "cache_read_tokens bigint",
    "cache_write_5m_tokens bigint",
    "cache_write_1h_tokens bigint",
    "price_version varchar(40)",
    "cost_usd numeric(24, 12)",
    "recorded_at timestamp with time zone",
  ]);
});

void test("the surfaces are the approved ones, and the table takes exactly these", () => {
  assert.deepEqual(
    [...USAGE_SURFACES],
    ["ops_assistant", "home_chat", "sports_agent", "support_chat", "research_agents", "eval"],
  );
  const sql = readFileSync(
    new URL("../../../drizzle/migrations/0092_model_usage.sql", import.meta.url),
    "utf8",
  );
  const listed = /"model_usage_surface_ck" CHECK \("surface" IN \(([^)]*)\)\)/.exec(sql)?.[1];
  assert.deepEqual(
    listed?.split(", ").map((x) => x.slice(1, -1)),
    [...USAGE_SURFACES],
  );
});
