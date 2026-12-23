import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  compareVenues,
  type BookQuoteInput,
  type ComparisonInput,
  type ExecutableRow,
  type VenueComparison,
} from "./compare.ts";
import { compareContracts } from "./equivalence.ts";
import { book, FEE_TYPE, feeVersion, terms } from "./fixtures-fake.ts";

const NOW = Date.parse("2027-01-10T18:00:00Z");
const A_TERMS = terms("polymarket", "a");
const B_TERMS = terms("kalshi", "b");
const EQUIVALENT = compareContracts(A_TERMS, B_TERMS);
// Hand-computed books. A: bids 0.40×5, 0.38×10; asks 0.42×3, 0.45×7 (mid 0.41).
const BOOK_A = book(
  [
    ["0.40", "5"],
    ["0.38", "10"],
  ],
  [
    ["0.42", "3"],
    ["0.45", "7"],
  ],
);
// B: bids 0.42×10; asks 0.44×10 (mid 0.43).
const BOOK_B = book([["0.42", "10"]], [["0.44", "10"]]);

const quote = (over: Partial<BookQuoteInput> = {}): BookQuoteInput => ({
  kind: "book",
  venue: "polymarket",
  contractId: "a",
  book: BOOK_A,
  venueTs: NOW - 4_000,
  receivedAt: NOW - 2_000,
  staleMs: 30_000,
  equivalence: "anchor",
  feeVersions: [feeVersion()],
  feeType: FEE_TYPE,
  ...over,
});
const other = (over: Partial<BookQuoteInput> = {}): BookQuoteInput =>
  quote({ venue: "kalshi", contractId: "b", book: BOOK_B, equivalence: EQUIVALENT, ...over });
const run = (quotes: ComparisonInput["quotes"], over: Partial<ComparisonInput> = {}) =>
  compareVenues({
    side: "buy",
    sizeContracts: 5,
    asOf: NOW,
    anchorContractId: "a",
    quotes,
    ...over,
  });
const row = (r: VenueComparison, venue: string): ExecutableRow => {
  const x = r.rows.find((q) => q.label === "executable" && q.venue === venue);
  if (x?.label !== "executable") throw new Error(`no row for ${venue}`);
  return x;
};
const q = (x: ExecutableRow) => {
  if (!x.quote) throw new Error(`no quote for ${x.venue}`);
  return x.quote;
};

void test("buy 5: fills, fees from the schedule, slippage, spread, depth and age, hand-computed", () => {
  const r = run([quote(), other()]);
  const a = row(r, "polymarket");
  assert.equal(a.status, "ok");
  assert.equal(a.rankable, true);
  assert.deepEqual(a.reasons, []);
  assert.equal(a.equivalence, "anchor");
  assert.equal(a.ageMs, 2_000);
  assert.equal(a.venueTs, NOW - 4_000);
  // 3 @ 0.42 + 2 @ 0.45 = 2.16; fee 0.05 × (3×0.42×0.58 + 2×0.45×0.55) = 0.03654 + 0.02475
  assert.deepEqual(a.quote, {
    requestedContracts: 5,
    filledContracts: 5,
    unfilledContracts: 0,
    availableContracts: 10,
    partial: false,
    bestPrice: 0.42,
    averageFillPrice: 0.432,
    worstPrice: 0.45,
    mid: 0.41,
    spread: 0.02,
    slippageVsTop: 0.012,
    depth2cUsd: 3.26,
    notionalUsd: 2.16,
    feesUsd: 0.06129,
    otherCostsUsd: 0,
    feeSchedule: { version: 1, review: "reviewed", feeType: FEE_TYPE },
    netUsd: 2.22129,
    netPricePerContract: 0.444258,
  });
  const b = row(r, "kalshi");
  assert.equal(b.equivalence, "equivalent");
  // 5 @ 0.44 = 2.20; fee 0.05 × 5 × 0.44 × 0.56 = 0.0616
  assert.equal(q(b).netUsd, 2.2616);
  assert.equal(q(b).netPricePerContract, 0.45232);
  assert.equal(q(b).slippageVsTop, 0);
  assert.deepEqual(r.comparison, {
    status: "comparable",
    reason: null,
    best: { venue: "polymarket", contractId: "a", netPricePerContract: 0.444258 },
    ranked: [
      { venue: "polymarket", contractId: "a", netPricePerContract: 0.444258 },
      { venue: "kalshi", contractId: "b", netPricePerContract: 0.45232 },
    ],
    differenceToNext: 0.008062,
    complete: true,
    excluded: [],
    note: r.comparison.note,
  });
});

void test("sell 5: fees come off the proceeds and the highest net price is first", () => {
  const r = run([quote(), other()], { side: "sell" });
  const a = q(row(r, "polymarket"));
  // 5 @ 0.40 = 2.00; fee 0.05 × 5 × 0.40 × 0.60 = 0.06
  assert.equal(a.bestPrice, 0.4);
  assert.equal(a.feesUsd, 0.06);
  assert.equal(a.netUsd, 1.94);
  assert.equal(a.netPricePerContract, 0.388);
  // 5 @ 0.42 = 2.10; fee 0.05 × 5 × 0.42 × 0.58 = 0.0609
  assert.equal(q(row(r, "kalshi")).netPricePerContract, 0.40782);
  assert.equal(r.comparison.best?.venue, "kalshi");
  assert.equal(r.comparison.differenceToNext, 0.01982);
  // sell 8 on A walks two bid levels: slippage is a cost, so positive
  const deep = run([quote(), other()], { side: "sell", sizeContracts: 8 });
  assert.equal(q(row(deep, "polymarket")).averageFillPrice, 0.3925);
  assert.equal(q(row(deep, "polymarket")).slippageVsTop, 0.0075);
});

void test("a reference price is labelled, kept apart and never ranked, however low", () => {
  const r = run([
    quote(),
    other(),
    { kind: "reference", source: "sportsbook consensus", price: 0.3, at: NOW - 60_000 },
    { kind: "reference", source: "last trade", price: null, at: null },
  ]);
  const refs = r.rows.filter((x) => x.label === "reference");
  assert.equal(refs.length, 2);
  assert.equal(refs[0]?.ageMs, 60_000);
  assert.match(refs[0]?.note ?? "", /never ranked/);
  assert.equal(r.comparison.ranked.length, 2);
  assert.equal(r.comparison.best?.venue, "polymarket");
  assert.ok(r.rows.every((x) => ["executable", "reference"].includes(x.label)));
  // one book and one reference is not a comparison
  const one = run([quote(), { kind: "reference", source: "consensus", price: 0.3, at: NOW }]);
  assert.equal(one.comparison.best, null);
  assert.equal(one.comparison.status, "not_comparable");
});

void test("a stale book shows no price and is never the best venue", () => {
  const cases: [Partial<BookQuoteInput>, RegExp][] = [
    [{ receivedAt: NOW - 30_001 }, /threshold 30000 ms/],
    [{ receivedAt: NOW + 1 }, /after as_of/],
    [{ feedStaleReasons: ["feed_not_confirmed"] }, /feed_not_confirmed/],
  ];
  for (const [over, why] of cases) {
    // the stale book would have been the lowest price by far
    const cheap = book([["0.10", "50"]], [["0.11", "50"]]);
    const r = run([quote({ ...over, book: cheap }), other()]);
    const a = row(r, "polymarket");
    assert.equal(a.status, "stale");
    assert.equal(a.quote, null);
    assert.equal(a.rankable, false);
    assert.match(a.reasons.join("; "), why);
    assert.equal(r.comparison.best, null);
    assert.equal(r.comparison.complete, false);
    assert.equal(r.comparison.excluded[0]?.status, "stale");
  }
  assert.equal(row(run([quote({ receivedAt: NOW - 30_000 }), other()]), "polymarket").status, "ok");
});

void test("a missing book, a book without a time and an empty side are missing", () => {
  const none = run([quote({ book: null }), other()]);
  assert.equal(row(none, "polymarket").status, "missing");
  assert.equal(row(none, "polymarket").quote, null);
  assert.equal(none.comparison.best, null);
  const untimed = run([quote({ venueTs: null }), other()]);
  assert.equal(row(untimed, "polymarket").status, "missing");
  assert.equal(row(untimed, "polymarket").quote, null);
  const noAsks = run([quote({ book: book([["0.40", "5"]], []) }), other()]);
  assert.equal(row(noAsks, "polymarket").status, "missing");
  assert.match(row(noAsks, "polymarket").reasons[0] ?? "", /nothing to buy/);
});

void test("a partial fill is shown as partial and never ranked", () => {
  const r = run([quote(), other()], { sizeContracts: 12 });
  const a = row(r, "polymarket");
  assert.equal(a.status, "partial");
  assert.equal(q(a).partial, true);
  assert.equal(q(a).filledContracts, 10);
  assert.equal(q(a).unfilledContracts, 2);
  assert.equal(q(a).availableContracts, 10);
  assert.equal(a.rankable, false);
  assert.equal(row(r, "kalshi").status, "partial");
  assert.equal(r.comparison.best, null);
  assert.deepEqual(r.comparison.ranked, []);
});

void test("a non-equivalent contract is labelled and left out; with one venue left nothing is named", () => {
  const not = compareContracts(A_TERMS, terms("kalshi", "b", { settlementCurrency: "USDC" }));
  const r = run([
    quote(),
    other({ book: book([["0.10", "50"]], [["0.11", "50"]]), equivalence: not }),
  ]);
  const b = row(r, "kalshi");
  assert.equal(b.status, "not_equivalent");
  assert.equal(b.equivalence, "not_equivalent");
  assert.match(b.reasons[0] ?? "", /currency/);
  assert.equal(r.comparison.best, null);
  // two equivalent venues still compare beside a third that is not
  const c = terms("kalshi", "c");
  const three = run([
    quote(),
    other(),
    other({
      contractId: "c",
      book: book([["0.10", "50"]], [["0.11", "50"]]),
      equivalence: compareContracts(A_TERMS, { ...c, expiryMs: 1 }),
    }),
  ]);
  assert.equal(three.comparison.best?.venue, "polymarket");
  assert.equal(three.comparison.complete, false);
  assert.deepEqual(
    three.comparison.excluded.map((x) => [x.contractId, x.status]),
    [["c", "not_equivalent"]],
  );
});

void test("an ambiguous contract anywhere means no venue is named at all", () => {
  const amb = compareContracts(A_TERMS, terms("kalshi", "c", { expiryMs: null }));
  assert.equal(amb.verdict, "ambiguous");
  const r = run([quote(), other(), other({ contractId: "c", equivalence: amb })]);
  assert.equal(
    r.rows.filter((x) => x.label === "executable" && x.status === "ambiguous").length,
    1,
  );
  assert.equal(r.comparison.status, "not_comparable");
  assert.equal(r.comparison.best, null);
  assert.equal(r.comparison.differenceToNext, null);
  assert.match(r.comparison.reason ?? "", /ambiguous/);
});

void test("a book without a verdict against the anchor is ambiguous", () => {
  const wrongPair = compareContracts(terms("polymarket", "z"), B_TERMS);
  const wrongVenue = compareContracts(A_TERMS, terms("polymarket", "b"));
  for (const equivalence of [null, wrongPair, wrongVenue, "anchor" as const]) {
    const r = run([quote(), other({ equivalence })]);
    assert.equal(row(r, "kalshi").status, "ambiguous");
    assert.equal(row(r, "kalshi").equivalence, "no_verdict");
    assert.equal(r.comparison.best, null);
  }
  // a verdict handed to the anchor's own row is not a verdict against it
  assert.equal(
    row(run([quote({ equivalence: EQUIVALENT }), other()]), "polymarket").status,
    "ambiguous",
  );
});

void test("no net price without a complete fee: the row says why and is not ranked", () => {
  const params = feeVersion().feeTypes[FEE_TYPE];
  const cases: [Partial<BookQuoteInput>, RegExp][] = [
    [{ feeVersions: [] }, /no fee schedule in force/],
    [{ feeVersions: [feeVersion({ validFrom: NOW + 1 })] }, /no fee schedule in force/],
    [{ feeType: "some_other_fee" }, /no fee rules for fee type/],
    [{ feeType: null }, /no fee rules/],
    [
      {
        feeVersions: [
          feeVersion({ feeTypes: { [FEE_TYPE]: { ...params, rounding: "up" } as typeof params } }),
        ],
      },
      /rounds fees "up"/,
    ],
    [
      {
        feeVersions: [
          feeVersion({
            other: [
              {
                name: "settlement fee",
                scope: "per_trade",
                usd: null,
                basis: "",
                source: "",
                note: "",
              },
            ],
          }),
        ],
      },
      /per-trade cost not known: settlement fee/,
    ],
  ];
  for (const [over, why] of cases) {
    const r = run([quote(), other(over)]);
    const b = row(r, "kalshi");
    assert.equal(b.status, "fees_unavailable", String(why));
    assert.match(b.reasons.join("; "), why);
    assert.equal(q(b).netUsd, null);
    assert.equal(q(b).netPricePerContract, null);
    assert.equal(q(b).averageFillPrice, 0.44);
    assert.equal(r.comparison.best, null);
  }
});

void test("a fee schedule that was not reviewed gives a number, marked, and no ranking", () => {
  for (const review of ["detected", "unverified"] as const) {
    const r = run([quote(), other({ feeVersions: [feeVersion({ review })] })]);
    const b = row(r, "kalshi");
    assert.equal(b.status, "fees_unconfirmed");
    assert.equal(q(b).feesUsd, 0.0616);
    assert.equal(q(b).feeSchedule?.review, review);
    assert.equal(b.rankable, false);
    assert.equal(r.comparison.best, null);
  }
});

void test("the schedule in force at as_of is the one used, and its per-trade costs are added", () => {
  const dear = feeVersion({
    version: 2,
    validFrom: NOW - 1,
    other: [
      { name: "per-order charge", scope: "per_trade", usd: 0.01, basis: "", source: "", note: "" },
    ],
  });
  const r = run([quote(), other({ feeVersions: [feeVersion(), dear] })]);
  const b = q(row(r, "kalshi"));
  assert.equal(b.feeSchedule?.version, 2);
  assert.equal(b.otherCostsUsd, 0.01);
  assert.equal(b.netUsd, 2.2716);
  const before = run([quote(), other({ feeVersions: [feeVersion(), dear] })], { asOf: NOW - 2 });
  assert.equal(q(row(before, "kalshi")).feeSchedule?.version, 1);
});

void test("a restricted venue's book is not read: no price, no times, never ranked", () => {
  const r = run([quote(), other({ restricted: { reason: "commercial use is prohibited" } })]);
  const b = row(r, "kalshi");
  assert.equal(b.status, "restricted");
  assert.deepEqual(b.reasons, ["commercial use is prohibited"]);
  assert.equal(b.quote, null);
  assert.equal(b.venueTs, null);
  assert.equal(b.ageMs, null);
  assert.equal(r.comparison.best, null);
  assert.doesNotMatch(JSON.stringify(b), /0\.4/);
});

void test("equal net prices name no venue; several reasons are all listed, most serious first", () => {
  const tie = run([quote({ book: BOOK_B }), other()]);
  assert.equal(tie.comparison.best, null);
  assert.match(tie.comparison.reason ?? "", /equal/);
  const many = run(
    [
      quote(),
      other({
        feeVersions: [],
        equivalence: compareContracts(A_TERMS, terms("kalshi", "b", { league: "nba" })),
      }),
    ],
    { sizeContracts: 12 },
  );
  const b = row(many, "kalshi");
  assert.equal(b.status, "not_equivalent");
  assert.equal(b.reasons.length, 3);
  assert.match(b.reasons[1] ?? "", /only 10 of 12/);
});

void test("size and as_of are checked", () => {
  for (const sizeContracts of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
    assert.throws(() => run([quote()], { sizeContracts }), /positive number of contracts/);
  assert.throws(() => run([quote()], { asOf: Number.NaN }), /as_of/);
});

void test("no claim of a riskless trade or a certain outcome anywhere in the module or its output", () => {
  const banned = /arbitrage|guarantee|risk[- ]?free|riskless|sure thing|locked[- ]in profit/i;
  const dir = new URL(".", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts")))
    assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), banned, f);
  assert.doesNotMatch(JSON.stringify(run([quote(), other()])), banned);
});
