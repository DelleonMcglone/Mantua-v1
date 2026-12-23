import assert from "node:assert/strict";
import { test } from "node:test";
import { FORBIDDEN, toApi, type ToolContext } from "../assistant/registry.ts";
import { book, FEE_TYPE, feeVersion, terms } from "./fixtures-fake.ts";
import {
  comparisonInput,
  comparisonTool,
  COMPARISON_TOOL_NAME,
  runComparison,
  type ComparisonToolDeps,
  type ComparisonToolInput,
  type ComparisonToolResult,
  type LoadedContract,
} from "./tool.ts";
import type { RightsReader } from "./venue-rights.ts";

const NOW = Date.parse("2027-01-10T18:00:00Z");
const INPUT: ComparisonToolInput = {
  gameId: "synthetic-game-1",
  outcome: "home",
  side: "buy",
  sizeContracts: 5,
};
const ALL_PERMITTED: RightsReader = {
  display: () => "authorized",
  commercial: () => ({ decision: "approved", basis: "synthetic" }),
  inference: () => "authorized",
};
const contract = (
  venue: "polymarket" | "kalshi",
  id: string,
  over: Partial<LoadedContract> = {},
): LoadedContract => ({
  terms: terms(venue, id),
  book:
    venue === "polymarket"
      ? book(
          [["0.40", "5"]],
          [
            ["0.42", "3"],
            ["0.45", "7"],
          ],
        )
      : book([["0.42", "10"]], [["0.44", "10"]]),
  venueTs: NOW - 4_000,
  receivedAt: NOW - 2_000,
  staleMs: 30_000,
  feeVersions: [feeVersion()],
  feeType: FEE_TYPE,
  ...over,
});
/** Deps whose loader records which venues it was asked for. */
function deps(
  contracts: readonly LoadedContract[],
  over: Partial<ComparisonToolDeps> = {},
  rights: RightsReader | null = ALL_PERMITTED,
) {
  const asked: string[][] = [];
  const d: ComparisonToolDeps = {
    venues: ["polymarket", "kalshi"],
    ...(rights ? { rights } : {}),
    load: (_i, venues) => {
      asked.push([...venues]);
      return Promise.resolve({
        contracts: contracts.filter((c) => venues.includes(c.terms.spec.identity.venue)),
        references: [
          { kind: "reference", source: "sportsbook consensus", price: 0.3, at: NOW - 60_000 },
        ],
      });
    },
    ...over,
  };
  return { d, asked };
}
const BOTH = [contract("polymarket", "a"), contract("kalshi", "b")];
type Out = ComparisonToolResult;
const books = (o: Out) => o.rows.flatMap((r) => (r.label === "executable" ? [r] : []));
const rowOf = (o: Out, venue: string) => {
  const r = o.rows.find((x) => x.label === "executable" && x.venue === venue);
  if (r?.label !== "executable") throw new Error(`no row for ${venue}`);
  return r;
};

void test("both venues usable and equivalent: rows are labelled, times are ISO, a best net price is named", async () => {
  const { d, asked } = deps(BOTH);
  const o = await runComparison(INPUT, d, NOW);
  assert.deepEqual(asked, [["polymarket", "kalshi"]]);
  assert.equal(o.asOf, "2027-01-10T18:00:00.000Z");
  assert.deepEqual(
    o.rows.map((r) => r.label),
    ["executable", "executable", "reference"],
  );
  const a = rowOf(o, "polymarket");
  assert.equal(a.status, "ok");
  assert.equal(a.quote?.netPricePerContract, 0.444258);
  assert.equal(a.receivedAt, "2027-01-10T17:59:58.000Z");
  assert.equal(o.comparison.status, "comparable");
  assert.deepEqual(o.comparison.best, {
    venue: "polymarket",
    contractId: "a",
    netPricePerContract: 0.444258,
  });
  assert.equal(o.comparison.complete, true);
  assert.ok(Object.keys(o.labels).includes("restricted"));
});

void test("under the registries as they stand Kalshi comes back restricted with no prices and is never loaded", async () => {
  const { d, asked } = deps(BOTH, {}, null);
  const o = await runComparison(INPUT, d, NOW);
  assert.deepEqual(asked, [["polymarket"]]);
  const k = rowOf(o, "kalshi");
  assert.equal(k.status, "restricted");
  assert.equal(k.quote, null);
  assert.equal(k.contractId, null);
  assert.match(k.reasons.join("; "), /commercial use is prohibited/);
  assert.equal(o.comparison.best, null);
  assert.equal(o.comparison.complete, false);
  // nothing of the Kalshi book (0.44 ask) is anywhere in the result
  assert.doesNotMatch(JSON.stringify(o), /0\.44\b/);
  assert.equal(o.rights.find((r) => r.venue === "kalshi")?.label, "restricted");
});

void test("a loader that returns a restricted venue anyway is not trusted with it", async () => {
  const { d } = deps(
    BOTH,
    { load: () => Promise.resolve({ contracts: BOTH, references: [] }) },
    null,
  );
  const o = await runComparison(INPUT, d, NOW);
  assert.equal(rowOf(o, "kalshi").status, "restricted");
  assert.equal(rowOf(o, "kalshi").quote, null);
  assert.doesNotMatch(JSON.stringify(o), /0\.44\b/);
});

void test("when a model provider is named, no venue is usable today and the loader is not called", async () => {
  const { d, asked } = deps(BOTH, { inferenceDestination: "anthropic" }, null);
  const o = await runComparison(INPUT, d, NOW);
  assert.deepEqual(asked, []);
  assert.deepEqual(
    books(o).map((r) => r.status),
    ["restricted", "restricted"],
  );
  assert.equal(o.comparison.best, null);
  assert.equal(o.comparison.status, "not_comparable");
});

void test("stale, missing and partial books are labelled and nothing is named", async () => {
  const stale = await runComparison(
    INPUT,
    deps([contract("polymarket", "a"), contract("kalshi", "b", { receivedAt: NOW - 60_000 })]).d,
    NOW,
  );
  assert.equal(rowOf(stale, "kalshi").status, "stale");
  assert.equal(rowOf(stale, "kalshi").quote, null);
  assert.equal(stale.comparison.best, null);

  const noBook = await runComparison(
    INPUT,
    deps([contract("polymarket", "a"), contract("kalshi", "b", { book: null })]).d,
    NOW,
  );
  assert.equal(rowOf(noBook, "kalshi").status, "missing");
  assert.equal(noBook.comparison.best, null);

  const noContract = await runComparison(INPUT, deps([contract("polymarket", "a")]).d, NOW);
  assert.equal(rowOf(noContract, "kalshi").status, "missing");
  assert.match(rowOf(noContract, "kalshi").reasons[0] ?? "", /no contract for this outcome/);
  assert.equal(noContract.comparison.best, null);
  assert.equal(noContract.comparison.complete, false);

  const partial = await runComparison({ ...INPUT, sizeContracts: 12 }, deps(BOTH).d, NOW);
  assert.equal(rowOf(partial, "polymarket").status, "partial");
  assert.equal(rowOf(partial, "polymarket").quote?.partial, true);
  assert.equal(partial.comparison.best, null);
});

void test("anything ambiguous means no venue is named", async () => {
  const cases: LoadedContract[] = [
    contract("kalshi", "b", { terms: terms("kalshi", "b", { expiryMs: null }) }),
    contract("kalshi", "b", { terms: terms("kalshi", "b", { settlementCurrency: null }) }),
    contract("kalshi", "b", { terms: terms("kalshi", "b", { league: null }) }),
  ];
  for (const b of cases) {
    const o = await runComparison(INPUT, deps([contract("polymarket", "a"), b]).d, NOW);
    assert.equal(rowOf(o, "kalshi").status, "ambiguous");
    assert.equal(o.comparison.best, null);
    assert.equal(o.comparison.status, "not_comparable");
  }
  // a third, ambiguous contract stops the two that do match from being ranked
  const third = contract("kalshi", "c", { terms: terms("kalshi", "c", { outcomes: null }) });
  const o = await runComparison(INPUT, deps([...BOTH, third]).d, NOW);
  assert.equal(o.comparison.best, null);
});

void test("a contract on other terms is labelled not equivalent, with the dimension", async () => {
  const usdc = contract("kalshi", "b", {
    terms: terms("kalshi", "b", { settlementCurrency: "USDC" }),
  });
  const o = await runComparison(INPUT, deps([contract("polymarket", "a"), usdc]).d, NOW);
  assert.equal(rowOf(o, "kalshi").status, "not_equivalent");
  assert.match(rowOf(o, "kalshi").reasons[0] ?? "", /currency/);
  assert.equal(o.comparison.best, null);
  const decided = deps([contract("polymarket", "a"), usdc], {
    equivalence: { sameCurrency: [{ currencies: ["USD", "USDC"], decision: "D-test" }] },
  });
  assert.equal((await runComparison(INPUT, decided.d, NOW)).comparison.best?.venue, "polymarket");
});

void test("an unknown game, or no usable venue, is not comparable", async () => {
  const { d } = deps([], { load: () => Promise.resolve(null) });
  const o = await runComparison(INPUT, d, NOW);
  assert.equal(o.comparison.status, "not_comparable");
  assert.equal(o.comparison.best, null);
  assert.deepEqual(
    books(o).map((r) => [r.status, r.reasons[0]]),
    [
      ["missing", "game not known"],
      ["missing", "game not known"],
    ],
  );
  const none = await runComparison(INPUT, deps(BOTH, { venues: [] }).d, NOW);
  assert.deepEqual(none.rows, []);
  assert.equal(none.comparison.best, null);
});

void test("the tool is declared as the assistant's tools are, and is read-only", async () => {
  const { d } = deps(BOTH);
  const tool = comparisonTool(d);
  assert.equal(tool.name, COMPARISON_TOOL_NAME);
  assert.equal(tool.kind, "read");
  assert.equal(tool.external, true);
  assert.ok(tool.description.length > 30);
  assert.doesNotMatch(tool.name.replaceAll("_", " "), FORBIDDEN);
  assert.doesNotMatch(tool.description, FORBIDDEN);
  assert.doesNotMatch(tool.description, /arbitrage|guarantee/i);
  const api = toApi(tool);
  assert.equal(api.input_schema.type, "object");
  for (const k of ["gameId", "outcome", "sizeContracts"])
    assert.ok(api.input_schema.required?.includes(k), k);
  const out = (await tool.run(
    comparisonInput.parse({ gameId: "g", outcome: "home", sizeContracts: 5 }),
    {
      now: NOW,
    } as ToolContext,
  )) as Out;
  assert.equal(out.side, "buy");
  assert.equal(out.comparison.best?.venue, "polymarket");
});

void test("the input schema is strict", () => {
  const ok = { gameId: "g", outcome: "draw", sizeContracts: 1 };
  assert.equal(comparisonInput.parse(ok).side, "buy");
  for (const bad of [
    { ...ok, sizeContracts: 0 },
    { ...ok, sizeContracts: -5 },
    { ...ok, sizeContracts: 1_000_001 },
    { ...ok, outcome: "over" },
    { ...ok, side: "hold" },
    { ...ok, gameId: "" },
    { ...ok, venue: "kalshi" },
  ])
    assert.equal(comparisonInput.safeParse(bad).success, false, JSON.stringify(bad));
});
