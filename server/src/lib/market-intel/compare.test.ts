import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  bookProblems,
  compareVenues,
  MAX_STALE_MS,
  MIN_SIZE_CONTRACTS,
  REFERENCE_WITHHELD,
  sizeAllowed,
  type BookQuoteInput,
  type ComparisonInput,
  type ExecutableRow,
  type VenueComparison,
} from "./compare.ts";
import { compareContracts, USD_USDC_NOTE } from "./equivalence.ts";
import { estimateCosts } from "../costs/estimate.ts";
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
  assert.deepEqual(a.notes, []);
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
    notes: [],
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
    {
      kind: "reference",
      source: "sportsbook consensus",
      sourceId: "synthetic-consensus",
      price: 0.3,
      at: NOW - 60_000,
    },
    {
      kind: "reference",
      source: "last trade",
      sourceId: "synthetic-trades",
      price: null,
      at: null,
    },
  ]);
  const refs = r.rows.filter((x) => x.label === "reference");
  assert.equal(refs.length, 2);
  assert.equal(refs[0]?.ageMs, 60_000);
  assert.match(refs[0]?.note ?? "", /never ranked/);
  assert.equal(r.comparison.ranked.length, 2);
  assert.equal(r.comparison.best?.venue, "polymarket");
  assert.ok(r.rows.every((x) => ["executable", "reference"].includes(x.label)));
  // one book and one reference is not a comparison
  const one = run([
    quote(),
    {
      kind: "reference",
      source: "consensus",
      sourceId: "synthetic-consensus",
      price: 0.3,
      at: NOW,
    },
  ]);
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
  const not = compareContracts(A_TERMS, terms("kalshi", "b", { settlementCurrency: "EUR" }));
  const r = run([
    quote(),
    other({ book: book([["0.10", "50"]], [["0.11", "50"]]), equivalence: not }),
  ]);
  const b = row(r, "kalshi");
  assert.equal(b.status, "not_equivalent");
  assert.equal(b.equivalence, "not_equivalent");
  assert.match(b.reasons[0] ?? "", /currency/);
  assert.equal(r.comparison.best, null);
  // Changed for review MI-4 (this test used to expect polymarket to be named):
  // a third contract that is not equivalent makes the comparison incomplete,
  // so no venue is named, and the two usable rows are not put in price order either.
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
  assert.equal(three.comparison.best, null);
  assert.equal(three.comparison.status, "not_comparable");
  assert.match(three.comparison.reason ?? "", /incomplete/);
  assert.equal(three.comparison.differenceToNext, null);
  assert.deepEqual(three.comparison.ranked, []);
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
  assert.deepEqual(tie.comparison.ranked, []);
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

void test("MI-1: a reference without a registry id, or marked restricted, shows no price and no time", () => {
  const r = run([
    quote(),
    other(),
    { kind: "reference", source: "last trade 0.4444", sourceId: null, price: 0.4444, at: NOW - 1 },
    { kind: "reference", source: "x", sourceId: "  ", price: 0.4444, at: NOW - 1 },
    {
      kind: "reference",
      source: "last trade 0.4444",
      sourceId: "kalshi",
      price: 0.4444,
      at: NOW - 1,
      restricted: { reason: "commercial use is prohibited" },
    },
  ]);
  const refs = r.rows.filter((x) => x.label === "reference");
  assert.equal(refs.length, 3);
  for (const x of refs) {
    assert.equal(x.status, "restricted");
    assert.equal(x.price, null);
    assert.equal(x.at, null);
    assert.equal(x.ageMs, null);
    assert.equal(x.source, REFERENCE_WITHHELD);
  }
  assert.match(refs[0]?.reasons[0] ?? "", /no data-source registry id/);
  assert.deepEqual(refs[2]?.reasons, ["commercial use is prohibited"]);
  // R1: the pure comparison cannot tell a registry id from any other text, so it repeats none
  assert.ok(refs.every((x) => x.sourceId === null));
  assert.doesNotMatch(JSON.stringify(refs), /4444/);
});

void test("MI-6: a reference price that is not a probability, or a time no Date can hold, is not shown", () => {
  const ref = (price: number | null, at: number | null) =>
    run([quote(), other(), { kind: "reference", source: "s", sourceId: "synthetic", price, at }])
      .rows[2];
  for (const [price, at] of [
    [-3, NOW - 1],
    [1.5, NOW - 1],
    [Number.NaN, NOW - 1],
    [0.3, 1.7e18],
    [0.3, Number.NaN],
    [0.3, NOW + 5_000],
    [0.3, null],
    [null, NOW - 1],
  ] as const) {
    const x = ref(price, at);
    assert.equal(x.label, "reference");
    assert.equal(x.status, "missing", `${String(price)} ${String(at)}`);
    assert.equal(x.price, null);
    assert.equal(x.at, null);
    assert.equal(x.ageMs, null);
  }
  const good = ref(0.3, NOW - 1);
  assert.equal(good.label === "reference" && good.status, "ok");
});

void test("MI-3: a fee number that is missing, a string or negative gives no net price and no ranking", () => {
  const params = feeVersion().feeTypes[FEE_TYPE];
  if (!params) throw new Error("fixture");
  const withParams = (over: Record<string, unknown>) =>
    feeVersion({ feeTypes: { [FEE_TYPE]: { ...params, ...over } } });
  const cost = (usd: unknown) =>
    feeVersion({
      other: [
        { name: "charge", scope: "per_trade", usd: usd as number, basis: "", source: "", note: "" },
      ],
    });
  const cases: [string, ReturnType<typeof feeVersion>, RegExp][] = [
    ["takerRate undefined", withParams({ takerRate: undefined }), /takerRate/],
    ["takerRate NaN", withParams({ takerRate: Number.NaN }), /takerRate/],
    ["takerRate string", withParams({ takerRate: "0.05" }), /takerRate/],
    ["takerRate negative", withParams({ takerRate: -5 }), /takerRate/],
    ["takerRate Infinity", withParams({ takerRate: Number.POSITIVE_INFINITY }), /takerRate/],
    ["makerRate negative", withParams({ makerRate: -0.01 }), /makerRate/],
    ["minFeeUsd string", withParams({ minFeeUsd: "0" }), /minFeeUsd/],
    ["roundDecimals missing", withParams({ roundDecimals: undefined }), /roundDecimals/],
    ["roundDecimals 2.5", withParams({ roundDecimals: 2.5 }), /roundDecimals/],
    ["roundDecimals 400", withParams({ roundDecimals: 400 }), /roundDecimals/],
    ["per-trade string", cost("0.01"), /per-trade cost not a number or negative: charge/],
    ["per-trade NaN", cost(Number.NaN), /per-trade cost not a number or negative/],
    ["per-trade negative", cost(-1), /per-trade cost not a number or negative/],
    ["per-trade undefined", cost(undefined), /per-trade cost not a number or negative/],
    ["other costs missing", feeVersion({ other: undefined as unknown as [] }), /not listed/],
  ];
  for (const [name, bad, why] of cases) {
    // the bad schedule is on the anchor, with a third equivalent contract: two rows stay `ok`
    const r = run([
      quote({ feeVersions: [bad] }),
      other(),
      other({ contractId: "c", equivalence: compareContracts(A_TERMS, terms("kalshi", "c")) }),
    ]);
    const a = row(r, "polymarket");
    assert.equal(a.status, "fees_unavailable", name);
    assert.equal(a.rankable, false, name);
    assert.match(a.reasons.join("; "), why, name);
    assert.equal(q(a).netUsd, null, name);
    assert.equal(q(a).netPricePerContract, null, name);
    assert.equal(r.comparison.best, null, name);
    assert.deepEqual(r.comparison.ranked, [], name);
    assert.doesNotMatch(JSON.stringify(r.comparison), /NaN|null,"netPricePerContract":null/, name);
  }
});

void test("MI-4: no venue is named unless every executable row is usable", () => {
  const third = (over: Partial<BookQuoteInput>) =>
    other({
      contractId: "c",
      equivalence: compareContracts(A_TERMS, terms("kalshi", "c")),
      ...over,
    });
  const cheap = book([["0.10", "50"]], [["0.11", "50"]]);
  const cases: [string, Partial<BookQuoteInput>][] = [
    ["stale", { receivedAt: NOW - 999_999, book: cheap }],
    ["missing", { book: null }],
    ["partial", { book: book([["0.40", "1"]], [["0.41", "1"]]) }],
    ["restricted", { restricted: { reason: "not permitted" } }],
    ["fees_unavailable", { feeVersions: [] }],
    ["fees_unconfirmed", { feeVersions: [feeVersion({ review: "detected" })] }],
  ];
  for (const [status, over] of cases) {
    const r = run([quote(), other(), third(over)]);
    assert.equal(r.rows.filter((x) => x.label === "executable").at(2)?.status, status);
    // two rows are still `ok`, and still nothing is named
    assert.equal(r.rows.filter((x) => x.label === "executable" && x.rankable).length, 2, status);
    assert.deepEqual(r.comparison.ranked, [], status);
    assert.equal(r.comparison.best, null, status);
    assert.equal(r.comparison.status, "not_comparable", status);
    assert.equal(r.comparison.differenceToNext, null, status);
    assert.equal(r.comparison.complete, false, status);
    assert.match(r.comparison.reason ?? "", /incomplete/, status);
  }
  // all three usable: one is named
  const all = run([quote(), other(), third({})]);
  assert.equal(all.comparison.complete, true);
  assert.equal(all.comparison.best?.venue, "polymarket");
});

void test("MI-8: a crossed, unsorted or malformed book shows no price and is not ranked", () => {
  const lv = (p: number, s: number) => ({
    price: { prob: p, native: String(p), unit: "usd_per_share" as const },
    sizeContracts: s,
    sizeUsd: p * s,
  });
  const bids = [lv(0.3, 10)];
  const cases: [string, BookQuoteInput["book"], RegExp][] = [
    ["crossed", { bids: [lv(0.5, 10)], asks: [lv(0.45, 10)] }, /at or above the best ask/],
    ["locked", { bids: [lv(0.45, 10)], asks: [lv(0.45, 10)] }, /at or above the best ask/],
    ["asks unsorted", { bids, asks: [lv(0.5, 10), lv(0.4, 10)] }, /asks are not best/],
    ["asks repeated", { bids, asks: [lv(0.4, 5), lv(0.4, 5)] }, /asks are not best/],
    ["bids unsorted", { bids: [lv(0.2, 5), lv(0.3, 5)], asks: [lv(0.4, 10)] }, /bids are not best/],
    ["zero size", { bids, asks: [lv(0.2, 0), lv(0.45, 10)] }, /no positive size/],
    ["negative size", { bids, asks: [lv(0.4, -10)] }, /no positive size/],
    ["NaN size", { bids, asks: [lv(0.4, Number.NaN)] }, /no positive size/],
    ["negative price", { bids, asks: [lv(-0.5, 10)] }, /no price strictly between 0 and 1/],
    ["price above 1", { bids, asks: [lv(1.2, 10)] }, /no price strictly between 0 and 1/],
    ["price 0", { bids, asks: [lv(0, 10)] }, /no price strictly between 0 and 1/],
    ["NaN price", { bids, asks: [lv(Number.NaN, 10)] }, /no price strictly between 0 and 1/],
    ["no sides", {} as BookQuoteInput["book"], /not lists of levels/],
    [
      "a level that is not a level",
      { bids, asks: [null] } as unknown as BookQuoteInput["book"],
      /no price strictly between 0 and 1/,
    ],
  ];
  for (const [name, bad, why] of cases) {
    const r = run([quote({ book: bad }), other()]);
    const a = row(r, "polymarket");
    assert.equal(a.status, "missing", name);
    assert.match(a.reasons.join("; "), /book not usable/, name);
    assert.match(a.reasons.join("; "), why, name);
    assert.equal(a.quote, null, name);
    assert.equal(a.rankable, false, name);
    assert.equal(r.comparison.best, null, name);
  }
  assert.deepEqual(bookProblems(BOOK_A), []);
  assert.deepEqual(bookProblems(book([["0.40", "5"]], [])), []);
});

void test("MI-9: a size under the minimum or off the step is refused, and the smallest size has a real net price", () => {
  for (const sizeContracts of [1e-7, 4e-7, 0.0000015, 0.009, 0.015, 5.005])
    assert.throws(() => run([quote(), other()], { sizeContracts }), /at least 0.01 contracts/);
  for (const sizeContracts of [0.01, 0.07, 0.1, 0.29, 1.15, 5, 1_000_000])
    assert.equal(sizeAllowed(sizeContracts), true, String(sizeContracts));
  const r = run([quote(), other()], { sizeContracts: MIN_SIZE_CONTRACTS });
  for (const venue of ["polymarket", "kalshi"]) {
    assert.equal(row(r, venue).status, "ok");
    assert.ok((q(row(r, venue)).netPricePerContract ?? 0) > 0.4);
  }
});

void test("MI-11: exactly one row may stand as the anchor", () => {
  // the same contract id marked as the anchor on two venues
  const two = run([quote(), quote({ venue: "kalshi", book: BOOK_B })]);
  assert.deepEqual(
    two.rows.map((x) => x.label === "executable" && x.status),
    ["ambiguous", "ambiguous"],
  );
  assert.match(row(two, "kalshi").reasons[0] ?? "", /more than one row is marked as the anchor/);
  assert.equal(two.comparison.best, null);
  assert.equal(two.comparison.status, "not_comparable");
  // no anchor row at all
  const c = compareContracts(A_TERMS, terms("kalshi", "c"));
  const none = run([other(), other({ contractId: "c", equivalence: c })]);
  assert.equal(none.comparison.best, null);
  assert.match(none.comparison.reason ?? "", /exactly one anchor/);
});

void test("MI-12: the staleness threshold is capped and a timestamp no Date can hold is no timestamp", () => {
  assert.equal(MAX_STALE_MS, 300_000);
  for (const staleMs of [1e12, MAX_STALE_MS + 1]) {
    const old = run([quote({ staleMs, receivedAt: NOW - MAX_STALE_MS - 1 }), other()]);
    assert.equal(row(old, "polymarket").status, "stale", String(staleMs));
    assert.equal(row(old, "polymarket").quote, null);
    assert.match(row(old, "polymarket").reasons[0] ?? "", /threshold 300000 ms/);
    assert.equal(old.comparison.best, null);
    // at the cap exactly it is still read
    const edge = run([quote({ staleMs, receivedAt: NOW - MAX_STALE_MS }), other()]);
    assert.equal(row(edge, "polymarket").status, "ok", String(staleMs));
  }
  // a 31-year-old book under an infinite threshold
  const ancient = run([
    quote({ staleMs: Number.POSITIVE_INFINITY, receivedAt: NOW - 1e12 }),
    other(),
  ]);
  assert.equal(row(ancient, "polymarket").status, "stale");
  // a threshold that is not a finite number, or is negative, reads nothing
  for (const staleMs of [Number.NaN, Number.POSITIVE_INFINITY, -1, undefined as unknown as number])
    assert.equal(row(run([quote({ staleMs }), other()]), "polymarket").status, "stale");
  // MI-6: nanosecond timestamps do not throw; the book has no usable time
  for (const over of [{ venueTs: 1.7e18 }, { receivedAt: 1.7e18 }, { venueTs: Number.NaN }]) {
    const r = run([quote(over), other()]);
    assert.equal(row(r, "polymarket").status, "missing");
    assert.match(row(r, "polymarket").reasons.join("; "), /without a usable timestamp/);
    assert.equal(row(r, "polymarket").quote, null);
    assert.equal(r.comparison.best, null);
  }
});

void test("R5: a row whose data cannot be read is marked, and the other rows are still compared", () => {
  const params = feeVersion().feeTypes[FEE_TYPE];
  const third = (over: Partial<BookQuoteInput> = {}) =>
    other({
      contractId: "c",
      equivalence: compareContracts(A_TERMS, terms("kalshi", "c")),
      ...over,
    });
  const bad = (x: unknown) => x as never;
  const thirdRow = (r: VenueComparison): ExecutableRow => {
    const x = r.rows.filter((y): y is ExecutableRow => y.label === "executable").at(2);
    if (!x) throw new Error("no third row");
    return x;
  };
  const feeCases: [string, Partial<BookQuoteInput>][] = [
    ["feeVersions [null]", { feeVersions: bad([null]) }],
    ["feeVersions not a list", { feeVersions: bad("schedule") }],
    ["feeVersions undefined", { feeVersions: bad(undefined) }],
    ["feeTypes undefined", { feeVersions: [feeVersion({ feeTypes: bad(undefined) })] }],
    ["other [null]", { feeVersions: [feeVersion({ other: bad([null]) })] }],
    ["params null", { feeVersions: [feeVersion({ feeTypes: { [FEE_TYPE]: bad(null) } })] }],
  ];
  assert.ok(params);
  for (const [name, over] of feeCases) {
    const r = run([quote(), other(), third(over)]);
    const c = thirdRow(r);
    assert.equal(c.status, "fees_unavailable", name);
    assert.equal(q(c).netPricePerContract, null, name);
    assert.equal(q(c).averageFillPrice, 0.44, name);
    // the two good rows are still worked out, though nothing is named beside an unusable row
    assert.equal(r.rows.filter((x) => x.label === "executable" && x.rankable).length, 2, name);
    assert.deepEqual(r.comparison.ranked, [], name);
    assert.equal(r.comparison.best, null, name);
  }
  const rowCases: [string, Partial<BookQuoteInput>][] = [
    ["book undefined", { book: bad(undefined) }],
    ["book a string", { book: bad("book") }],
    ["equivalence malformed", { equivalence: bad({ verdict: "equivalent" }) }],
    ["feedStaleReasons not a list", { feedStaleReasons: bad(5) }],
  ];
  for (const [name, over] of rowCases) {
    const r = run([quote(), other(), third(over)]);
    const c = thirdRow(r);
    assert.equal(c.rankable, false, name);
    assert.equal(c.quote, null, name);
    assert.ok(["missing", "ambiguous"].includes(c.status), name);
    assert.equal(r.rows.filter((x) => x.label === "executable" && x.rankable).length, 2, name);
    assert.deepEqual(r.comparison.ranked, [], name);
    assert.equal(r.comparison.best, null, name);
  }
  // an input that is not a row at all is withheld, not thrown on
  const odd = run([quote(), other(), bad(null), bad("x"), bad({ kind: "reference" })]);
  assert.equal(odd.rows.length, 5);
  assert.deepEqual(
    odd.rows.slice(2).map((x) => [x.label, x.label === "reference" && x.status]),
    [
      ["reference", "restricted"],
      ["reference", "restricted"],
      ["reference", "restricted"],
    ],
  );
  assert.equal(odd.comparison.best?.venue, "polymarket");
});

void test("MI-12: a book the venue timestamped after as_of is not usable", () => {
  const r = run([quote({ venueTs: NOW + 1 }), other()]);
  assert.equal(row(r, "polymarket").status, "stale");
  assert.match(row(r, "polymarket").reasons[0] ?? "", /timestamped by the venue after as_of/);
  assert.equal(row(r, "polymarket").quote, null);
  assert.equal(r.comparison.best, null);
  assert.equal(row(run([quote({ venueTs: NOW }), other()]), "polymarket").status, "ok");
});

void test("A4: USD against USDC is ranked with the note on the row and on the comparison; no other pair is", () => {
  const against = (currency: string) =>
    compareContracts(A_TERMS, terms("kalshi", "b", { settlementCurrency: currency }));
  const r = run([quote(), other({ equivalence: against("USDC") })]);
  assert.equal(r.comparison.best?.venue, "polymarket");
  assert.deepEqual(row(r, "kalshi").notes, [USD_USDC_NOTE]);
  assert.deepEqual(row(r, "polymarket").notes, []);
  assert.deepEqual(r.comparison.notes, [USD_USDC_NOTE]);
  for (const currency of ["pUSD", "USDT", "USDC.e", "EUR"]) {
    const x = run([quote(), other({ equivalence: against(currency) })]);
    assert.equal(row(x, "kalshi").status, "not_equivalent", currency);
    assert.equal(x.comparison.best, null, currency);
    assert.deepEqual(x.comparison.ranked, [], currency);
    assert.deepEqual(x.comparison.notes, [], currency);
  }
});

void test("A4: a threshold given as text, a negative time and a side that is not a side are refused", () => {
  const bad = (x: unknown) => x as never;
  // "30000" used to be read as the number 30000
  const text = run([quote({ staleMs: bad("30000") }), other()]);
  assert.equal(row(text, "polymarket").status, "stale");
  assert.equal(text.comparison.best, null);
  for (const over of [{ venueTs: -1 }, { receivedAt: -1 }]) {
    const x = row(run([quote(over), other()]), "polymarket");
    assert.equal(x.status, "missing");
    assert.equal(x.quote, null);
  }
  assert.throws(() => run([quote(), other()], { asOf: -1 }), /as_of/);
  // anything but "buy" used to be worked out as a sale
  for (const side of ["hold", "", null, undefined, 1])
    assert.throws(() => run([quote(), other()], { side: bad(side) }), /side must be buy or sell/);
  assert.throws(() => run([quote()], { sizeContracts: bad("5") }), /positive number/);
});

void test("A4: the fee on a purchase is the one estimate_costs gives (Task 016)", () => {
  const costs = estimateCosts({
    venue: "polymarket",
    contractId: "a",
    side: "buy",
    orderType: "taker",
    path: "hold_to_settlement",
    size: 5,
    asOf: NOW,
    book: BOOK_A,
    versions: [feeVersion()],
    feeType: FEE_TYPE,
    priceRisk: null,
  });
  assert.ok(costs.available);
  assert.equal(
    q(row(run([quote(), other()]), "polymarket")).feesUsd,
    costs.components.find((c) => c.name === "fees")?.usd,
  );
});

void test("a reference price past its age limit is missing with the reason", () => {
  const ref = (age: number, maxAgeMs?: unknown) => {
    const r = run([
      quote(),
      other(),
      {
        kind: "reference",
        source: "synthetic",
        sourceId: "synthetic",
        price: 0.5,
        at: NOW - age,
        ...(maxAgeMs === undefined ? {} : { maxAgeMs: maxAgeMs as number }),
      },
    ]).rows.find((x) => x.label === "reference");
    if (r?.label !== "reference") throw new Error("no reference");
    return r;
  };
  assert.equal(ref(60_000, 60_000).status, "ok");
  assert.equal(ref(60_001).status, "ok");
  const old = ref(60_001, 60_000);
  assert.deepEqual([old.status, old.price, old.at, old.ageMs], ["missing", null, null, null]);
  assert.match(old.reasons.join(), /60001 ms before as_of \(limit 60000 ms\)/);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, "60000", null])
    assert.equal(ref(1, bad).status, "missing", String(bad));
});
