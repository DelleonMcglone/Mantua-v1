/**
 * A5 — R2, R4 and R5 without a database: what a caller may send, which
 * correlation models give an estimate, what a risk state must be, and who
 * may import the readers. The readers themselves are tested against
 * Postgres in `../portfolio-intel-readers-db.test.ts`.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { DB } from "../../db/client.ts";
import { analyzeChange, applyChange } from "./change-analysis.ts";
import { committedContext } from "./context.ts";
import { dependencyModel, pairDependence } from "./dependency.ts";
import {
  AS_OF,
  calm,
  candidateRequest,
  contextFor,
  eligibilityDoc,
  event,
  model,
  pos,
  request,
  ruleFor,
  strangeModel,
} from "./intel-fake.ts";
import { storedModelsAt } from "./models-read.ts";
import { optimizeAllocation } from "./optimizer.ts";
import { jointRisk } from "./scenario-risk.ts";
import { resolveInput } from "./optimizer-internal.ts";
import { outcomeProbs, payoutProbability } from "../contract-spec/payout.ts";
import { probabilitySensitivity } from "./sensitivity.ts";

/** A database nothing may read: any use of it throws, and is counted. */
let reads = 0;
const NO_DB = new Proxy(
  {},
  {
    get: () => {
      reads += 1;
      throw new Error("connection refused");
    },
  },
) as unknown as DB;
const REF = { contractId: "c1", side: "yes" as const };

void test("R2: a request carrying anything a reader supplies is refused, by name, before any read", async () => {
  const sent: [string, unknown][] = [
    ["asOf", AS_OF],
    ["availableUsd", 1e6],
    ["capitalUsd", 1e6],
    ["context", {}],
    ["eligibility", []],
    ["events", [event("g1", "nfl", [0.6, 0.4])]],
    ["existing", []],
    ["limits", {}],
    ["loadSignal", () => Promise.resolve(null)],
    ["models", new Map()],
    ["peakEquityUsd", 1],
    ["responses", []],
    ["riskState", calm()],
    ["settings", {}],
  ];
  reads = 0;
  const base = { accountType: "paper" as const, candidates: [REF] };
  for (const [k, v] of sent) {
    const req = { ...base, [k]: v };
    const a = await optimizeAllocation(NO_DB, req);
    assert.equal(a.status, "refused", k);
    assert.match(a.reasons[0], new RegExp(`the request carries ${k}: `), k);
    assert.equal(a.totals.stakeUsd, 0);
    assert.equal((await probabilitySensitivity(NO_DB, req)).base.status, "refused", k);
    const c = await analyzeChange(NO_DB, {
      accountType: "paper",
      change: { add: [], reduce: [] },
      [k]: v,
    });
    assert.ok(!c.ok && c.reason.startsWith(`the request carries ${k}: `), k);
  }
  // nor on a candidate or an addition
  for (const k of ["costs", "expectedReturn", "kickoffMs", "payoutBy", "probability", "rule"]) {
    const a = await optimizeAllocation(NO_DB, { ...base, candidates: [{ ...REF, [k]: 0.9 }] });
    assert.match(a.reasons[0], new RegExp(`a candidate carries ${k}: `), k);
    const c = await analyzeChange(NO_DB, {
      accountType: "paper",
      change: { add: [{ ...REF, contracts: 1, [k]: 0.9 }], reduce: [] },
    });
    assert.ok(!c.ok && c.reason.startsWith(`an addition carries ${k}: `), k);
  }
  const old = await optimizeAllocation(NO_DB, { ...base, candidates: [candidateRequest()] });
  assert.equal(old.status, "refused");
  assert.equal(reads, 0, "nothing was read");
});

void test("paper and live are never combined: one account type a request, and no other value", async () => {
  for (const accountType of ["both", "", undefined, null, ["paper", "live"]]) {
    const req = { accountType, candidates: [REF] } as never;
    const a = await optimizeAllocation(NO_DB, req);
    assert.equal(a.status, "refused");
    assert.match(a.reasons[0], /neither paper nor live/);
    const c = await analyzeChange(NO_DB, {
      accountType,
      change: { add: [], reduce: [] },
    } as never);
    assert.ok(!c.ok && /neither paper nor live/.test(c.reason));
  }
});

void test("a request is read once: a getter or proxy that changes its answer changes nothing", async () => {
  const counts = new Map<string, number>();
  /** An object whose every field answers the first value once and the second ever after. */
  const turning = (what: string, first: object, second: Record<string, unknown>): never =>
    new Proxy(first, {
      get: (t, k) => {
        const key = `${what}.${String(k)}`;
        const n = (counts.get(key) ?? 0) + 1;
        counts.set(key, n);
        return (n === 1 ? t : second)[k as never];
      },
    }) as never;
  const live = { accountType: "live", candidates: [], change: {}, seed: 9 };
  const other = { contractId: "c9", side: "no", contracts: 9e9, positionId: "p9" };
  const candidates = [turning("candidate", REF, other)];
  const a = await optimizeAllocation(
    NO_DB,
    turning("request", { accountType: "paper", candidates, seed: 1 }, live),
  );
  assert.equal(a.accountType, "paper");
  assert.match(a.reasons[0], /connection refused/, "it was accepted, as first read");
  const s = await probabilitySensitivity(
    NO_DB,
    { accountType: "paper", candidates: [REF] },
    turning("options", { shifts: [0.1], draws: 1, seed: 1 }, { draws: 1e9 }),
  );
  assert.match(s.reasons[0], /connection refused/);
  const change = turning(
    "change",
    {
      add: [turning("addition", { ...REF, contracts: 1 }, other)],
      reduce: [turning("reduction", { positionId: "p", contracts: 1 }, other)],
    },
    { add: [], reduce: [] },
  );
  const c = await analyzeChange(NO_DB, turning("whole", { accountType: "paper", change }, live));
  assert.equal(c.accountType, "paper");
  assert.ok(!c.ok && /connection refused/.test(c.reason));
  assert.ok(counts.size >= 13, [...counts.keys()].join(", "));
  for (const [k, n] of counts) assert.equal(n, 1, `${k} was read ${String(n)} times`);
  // a list that grows after its length was read, and a field that throws
  let lengths = 0;
  const growing = new Proxy([REF], {
    get: (t, k) => (k === "length" ? ((lengths += 1), lengths === 1 ? 1 : 1e6) : t[k as never]),
  });
  await optimizeAllocation(NO_DB, { accountType: "paper", candidates: growing });
  assert.equal(lengths, 1);
  const throwing = {
    get accountType(): never {
      throw new Error("no");
    },
    candidates: [REF],
  };
  const t = await optimizeAllocation(NO_DB, throwing);
  assert.deepEqual([t.status, t.accountType], ["refused", null]);
  assert.match(t.reasons[0], /the request could not be read/);
});

void test("only own fields count: an inherited one is not used, and a hidden one is refused", async () => {
  let asked = 0;
  const parent = {
    get seed() {
      asked += 1;
      return 7;
    },
    get accountType() {
      asked += 1;
      return "paper";
    },
  };
  const own = Object.assign(Object.create(parent) as object, { candidates: [REF] }) as never;
  const a = await optimizeAllocation(NO_DB, own);
  assert.match(a.reasons[0], /neither paper nor live/);
  assert.equal(asked, 0);
  const hide = (o: object, k: string | symbol): never =>
    Object.defineProperty(o, k, { value: 1, enumerable: false }) as never;
  const ok = () => ({ accountType: "paper" as const, candidates: [{ ...REF }] });
  const change = () => ({ accountType: "paper" as const, change: { add: [], reduce: [] } });
  for (const k of ["asOf", "toString", Symbol("asOf")]) {
    const why = (await optimizeAllocation(NO_DB, hide(ok(), k))).reasons[0];
    assert.ok(why.includes(`the request carries ${String(k)}: `), why);
    const inner = await optimizeAllocation(NO_DB, {
      accountType: "paper",
      candidates: [hide({ ...REF }, k)],
    });
    assert.ok(inner.reasons[0].includes(`a candidate carries ${String(k)}: `));
    const c = await analyzeChange(NO_DB, hide(change(), k));
    assert.ok(!c.ok && c.reason.includes(`the request carries ${String(k)}: `));
  }
});

void test("sizes, ids, sides, seeds and lists are checked before any read", async () => {
  reads = 0;
  const optimize = async (over: object) =>
    (
      await optimizeAllocation(NO_DB, {
        accountType: "paper",
        candidates: [REF],
        ...over,
      } as never)
    ).reasons[0];
  const long = "x".repeat(201);
  const many = Array.from({ length: 51 }, (_, k) => ({ contractId: `c${String(k)}`, side: "yes" }));
  const cases: [object, RegExp][] = [
    ...["1", 1.5, Number.NaN, Infinity, null, 1n, [1]].map((seed): [object, RegExp] => [
      { seed },
      /the seed is not a whole number/,
    ]),
    ...["1", -1, Number.NaN, Infinity].map((maxLockupDays): [object, RegExp] => [
      { maxLockupDays },
      /longest lock-up is not a number of days/,
    ]),
    ...["", 5, null, long, ["c1"]].map((contractId): [object, RegExp] => [
      { candidates: [{ contractId, side: "yes" }] },
      /names no contract/,
    ]),
    ...["YES", "", null, true, ["yes"], undefined].map((side): [object, RegExp] => [
      { candidates: [{ contractId: "c1", side }] },
      /a side other than yes or no/,
    ]),
    [{ candidates: "c1" }, /not a list/],
    [{ candidates: { length: 1, 0: REF } }, /not a list/],
    [{ candidates: [REF, REF] }, /name c1:yes more than once/],
    [{ candidates: many }, /more than 50/],
    // a hole in a list is not filled from the prototype
    [{ candidates: new Array(1) }, /a candidate is not an object/],
  ];
  for (const [over, why] of cases) assert.match(await optimize(over), why);

  const reason = async (change: object, over: object = {}) => {
    const c = await analyzeChange(NO_DB, {
      accountType: "paper",
      change: { add: [], reduce: [], ...change },
      ...over,
    } as never);
    return c.ok ? "accepted" : c.reason;
  };
  const off = (contracts: unknown, positionId: unknown = "p") => ({ positionId, contracts });
  // two strings would have been joined into 11 contracts
  assert.match(
    await reason({ reduce: [off("1", "p"), off("1", "p")] }),
    /not a number of contracts/,
  );
  for (const n of ["1", 0, -1, Number.NaN, Infinity, null, undefined, 1n, [1], true]) {
    assert.match(await reason({ reduce: [off(n)] }), /a reduction's size is not a number/);
    assert.match(
      await reason({ add: [{ ...REF, contracts: n }] }),
      /an addition's size is not a whole number/,
    );
  }
  assert.match(await reason({ add: [{ ...REF, contracts: 1.5 }] }), /not a whole number/);
  assert.match(await reason({ reduce: [off(1, 7)] }), /names no position/);
  assert.match(await reason({ reduce: [off(1), off(2)] }), /reductions name p more than once/);
  const plus = { ...REF, contracts: 1 };
  assert.match(await reason({ add: [plus, plus] }), /additions name c1:yes more than once/);
  assert.match(await reason({ add: many }), /additions are more than 50/);
  assert.match(
    await reason({ reduce: many.map((x) => off(1, x.contractId)) }),
    /reductions are more than 50/,
  );
  assert.match(await reason({}, { seed: "1" }), /the seed is not a whole number/);
  for (const o of [
    { draws: 501 },
    { draws: "1" },
    { seed: 0.5 },
    { noiseSd: "0.1" },
    { shifts: ["0.1"] },
    { shifts: new Array(51).fill(0) },
    { approved: true },
    null,
  ]) {
    const s = await probabilitySensitivity(
      NO_DB,
      { accountType: "paper", candidates: [REF] },
      o as never,
    );
    assert.equal(s.base.status, "refused");
    assert.doesNotMatch(s.reasons[0], /connection refused/);
  }
  assert.equal(reads, 0, "nothing was read");
  // fifty are accepted, and so is a fraction off a holding
  assert.match(await optimize({ candidates: many.slice(1) }), /connection refused/);
  assert.match(await reason({ reduce: [off(0.5)] }), /connection refused/);
});

void test("no request at all is a refusal, not an error", async () => {
  for (const req of [null, undefined, 1, "paper", [], () => 1] as never[]) {
    const a = await optimizeAllocation(NO_DB, req);
    assert.deepEqual([a.status, a.accountType, a.totals.stakeUsd], ["refused", null, 0]);
    assert.equal((await probabilitySensitivity(NO_DB, req)).base.status, "refused");
    const c = await analyzeChange(NO_DB, req);
    assert.deepEqual([c.ok, c.accountType], [false, null]);
  }
});

void test("a size that is not a number is refused by the analysis itself too", () => {
  const held = [pos({ id: "h", eventId: "g1", contracts: 100 })];
  const off = { positionId: "h", contracts: "1" as never };
  assert.equal(applyChange(held, { add: [], reduce: [off, off] }).problems.length, 2);
});

void test("R5: a database that cannot be read is an unknown risk state, and every entry point refuses", async () => {
  const a = await optimizeAllocation(NO_DB, { accountType: "paper", candidates: [REF] });
  assert.equal(a.status, "refused");
  assert.match(a.reasons[0], /risk state is unknown: .*connection refused/);
  const s = await probabilitySensitivity(NO_DB, { accountType: "paper", candidates: [REF] });
  assert.equal(s.base.status, "refused");
  const c = await analyzeChange(NO_DB, {
    accountType: "paper",
    change: { add: [], reduce: [] },
  });
  assert.ok(!c.ok && /risk state is unknown: .*connection refused/.test(c.reason));
});

void test("R5: a context takes a stated risk state: unknown and a bare list are refused, none active proceeds", () => {
  const bad: [unknown, RegExp][] = [
    [[], /risk state was not given/],
    [undefined, /risk state was not given/],
    [{ state: "fine", asOf: AS_OF }, /risk state was not given/],
    [{ state: "unknown", asOf: AS_OF, reason: "stale mark" }, /risk state is unknown: stale mark/],
    [calm(AS_OF - 1), /read for another time/],
    [{ ...calm(), responses: [] }, /carries responses/],
    [{ state: "active", asOf: AS_OF, drawdownPct: 0.1, responses: [] }, /names none/],
    [{ state: "active", asOf: AS_OF, drawdownPct: 0.1 }, /response/],
  ];
  for (const [risk, why] of bad)
    assert.throws(() => committedContext(AS_OF, risk as never), why, JSON.stringify(risk));
  assert.equal(committedContext(AS_OF, calm()).settings.policyResponse, undefined);
});

void test("R4: only the stored model gives an estimate; any other carries the conservative fallback", () => {
  const [a, b] = [event("g1", "nfl", [0.6, 0.4]), event("g2", "nfl", [0.5, 0.5])];
  const stored = storedModelsAt(AS_OF);
  const m = stored.get("nfl");
  assert.ok(m, "Task 024's model is stored and in force");
  assert.ok(Object.isFrozen(m) && Object.isFrozen(m.estimates));
  assert.equal(pairDependence(a, b, stored).supported, true);
  // none before it was fitted
  assert.equal(storedModelsAt(m.fittedAt - 1).get("nfl"), null);

  const claims: [string, ReadonlyMap<string, typeof m>][] = [
    // a caller's model claiming a hedge: opposite sides that never lose together
    ["made up", new Map([["nfl", strangeModel(-0.9)]])],
    ["a copy of the stored one", new Map([["nfl", structuredClone(m)]])],
    ["the stored one spread with a new figure", new Map([["nfl", { ...m, version: 2 }]])],
  ];
  const held = [pos({ id: "1", eventId: "g1" }), pos({ id: "2", eventId: "g2" })];
  const o = { percentile: 0.05, simulations: 4000 };
  const none = jointRisk(held, [a, b], new Map(), o);
  for (const [name, models] of claims) {
    const d = pairDependence(a, b, models);
    assert.deepEqual([d.supported, d.rho], [false, 0], name);
    const r = jointRisk(held, [a, b], models, o);
    assert.ok(r.conservative.expectedShortfallUsd <= none.conservative.expectedShortfallUsd, name);
    assert.deepEqual(r.central, none.central, name);
    assert.match(
      JSON.stringify(dependencyModel(held, [a, b], models)),
      /No stored correlation model/,
    );
  }
  // the stored NFL model says nothing about another league
  const [x, y] = [event("b1", "nba", [0.5, 0.5]), event("b2", "nba", [0.5, 0.5])];
  assert.equal(pairDependence(x, y, new Map([["nba", m]])).supported, false);
  // the test kit's stand-in is taken, so the checks above are not vacuous
  assert.equal(pairDependence(a, b, new Map([["nfl", model(0.2)]])).supported, true);
});

void test("R2: a forecast values a contract through its stored payout rule, a tie included, or not at all", async () => {
  // an NFL regular season game: home, tie, away, the tie paying half as the contract's rule says
  const g = event("g1", "nfl", [0.6, 0.01, 0.39], { outcomes: ["home", "tie", "away"] });
  const rule = ruleFor("g1", "home", "REG");
  const c = (over: object = {}) => candidateRequest({ rule, payoutBy: { tie: 0.5 }, ...over });
  const p = async (over: object = {}) =>
    (
      await resolveInput(
        request({ events: [g], candidates: [c(over)] }),
        contextFor(eligibilityDoc()),
      )
    ).candidates[0].expectedReturn?.pCentral ?? null;
  const x = payoutProbability(rule.spec, outcomeProbs(0.7, "REG"));
  assert.ok(x.supported);
  assert.equal(await p(), x.expectedPayout);
  assert.notEqual(x.expectedPayout, 0.7, "the tie is in it");
  for (const [name, over] of [
    ["no rule", { rule: null }],
    ["a rule for another game", { rule: ruleFor("g2", "home", "REG") }],
    ["a rule for the other side", { outcome: "away", teamKey: rule.spec.identity.homeTeamKey }],
    ["a tie payout that is not the rule's", { payoutBy: { tie: 1 } }],
    ["no tie payout on a game that can tie", { payoutBy: undefined }],
  ] as const)
    assert.equal(await p(over), null, name);
});

void test("the readers are used only by the entry points' path, and only the three operator surfaces import the module", () => {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const files = (readdirSync(src, { recursive: true }) as string[])
    .map((f) => f.split("\\").join("/"))
    .filter((f) => /\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(f) && !/\.test\.[cm]?tsx?$/.test(f))
    .map((path) => ({ path, text: readFileSync(`${src}${path}`, "utf8") }));
  assert.ok(files.length > 500, "the scan sees the whole of server/src");
  const DIR = "lib/portfolio-intel/";
  const importing = (name: string) => {
    const re = new RegExp(`(from|import|require)\\s*\\(?\\s*["'\`][^"'\`\\n]*${name}`);
    return files
      .filter((f) => f.path.startsWith(DIR) && re.test(f.text) && f.path !== `${DIR}intel-fake.ts`)
      .map((f) => f.path.replace(DIR, ""))
      .sort();
  };
  // plan B2: the operator's preview and the assistant's portfolio tools, through the entry points only
  assert.deepEqual(
    files
      .filter((f) => !f.path.startsWith(DIR) && f.text.includes("portfolio-intel"))
      .map((f) => [f.path, [...f.text.matchAll(/portfolio-intel\/[\w-]+\.ts/g)].map(String).sort()])
      .sort(),
    [
      ["lib/assistant/tools-portfolio.ts", ["portfolio-intel/change-report.ts"]],
      [
        "lib/preview/portfolio-change.ts",
        [
          "portfolio-intel/change-report.ts",
          "portfolio-intel/change-report.ts",
          "portfolio-intel/optimizer.ts",
        ],
      ],
      // plan B3: the account's risk state, which decides whether a simulated run may start; no analysis
      ["lib/preview/routing-account.ts", ["portfolio-intel/risk-state-read.ts"]],
    ],
  );
  assert.deepEqual(importing("/request.ts"), [
    "change-analysis.ts",
    "optimizer.ts",
    "sensitivity.ts",
  ]);
  assert.deepEqual(importing("/risk-state-read.ts"), ["change-analysis.ts", "request.ts"]);
  assert.deepEqual(importing("/portfolio-read.ts"), [
    "change-analysis.ts",
    "optimizer.ts",
    "request.ts",
  ]);
  assert.deepEqual(importing("/forecast-read.ts"), [
    "change-analysis.ts",
    "portfolio-read.ts",
    "request.ts",
  ]);
  assert.deepEqual(importing("/models-read.ts"), [
    "change-analysis.ts",
    "dependency.ts",
    "request.ts",
  ]);
  const calling = (re: RegExp) =>
    files
      .filter((f) => re.test(f.text) && f.path !== `${DIR}intel-fake.ts`)
      .map((f) => f.path)
      .sort();
  assert.deepEqual(calling(/committedContext\(/), [`${DIR}context.ts`, `${DIR}request.ts`]);
});
