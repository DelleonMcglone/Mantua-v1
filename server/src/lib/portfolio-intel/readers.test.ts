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
import { analyzeChange } from "./change-analysis.ts";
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

void test("the readers are used only by the entry points' path, and nothing outside the module imports it", () => {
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
  // no route, chat, assistant, job or script reaches the module
  assert.deepEqual(
    files.filter((f) => !f.path.startsWith(DIR) && f.text.includes("portfolio-intel")),
    [],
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
