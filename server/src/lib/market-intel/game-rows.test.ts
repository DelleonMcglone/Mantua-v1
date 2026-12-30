/**
 * B1 — one game's venue rows. No provider: the registries as they stand let
 * stored Polymarket prices be displayed, so the figures are checked here. The
 * approved provider is given the same rows (D-204); for any other every row is
 * withheld and the loader is never called.
 * Synthetic contracts and books only.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { known } from "../contract-spec/field.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { book, feeVersion, FEE_TYPE, terms } from "./fixtures-fake.ts";
import { USD_USDC_NOTE } from "./equivalence.ts";
import {
  GAME_ROW_SIZE,
  GAME_ROWS_NOTE,
  gameVenueRows,
  UNAVAILABLE,
  venueRowsOf,
  type GameVenueRow,
} from "./game-rows.ts";
import { runComparison, type ComparisonLoader, type LoadedContract } from "./tool.ts";

const NOW = Date.parse("2027-01-10T18:00:00Z");
const GAME = "synthetic-game-1";

const loaded = (
  id: string,
  over: Partial<LoadedContract> = {},
  edit: (s: ContractSpec) => ContractSpec = (s) => s,
  venue: "polymarket" | "kalshi" = "polymarket",
): LoadedContract => ({
  terms: terms(venue, id, {}, edit),
  book: book([["0.40", "50"]], [["0.42", "50"]]),
  venueTs: NOW - 60_000,
  receivedAt: NOW - 30_000,
  staleMs: 300_000,
  feeVersions: [feeVersion()],
  feeType: FEE_TYPE,
  ...over,
});
/** A loader with the given home contracts, and what it was asked. */
function loader(contracts: LoadedContract[]) {
  const asked: { outcome: string; venues: readonly string[] }[] = [];
  const load: ComparisonLoader = (input, venues) => {
    asked.push({ outcome: input.outcome, venues });
    return Promise.resolve({
      contracts: input.outcome === "home" ? contracts : [],
      references: [
        { kind: "reference", source: "consensus", sourceId: "the-odds-api", price: 0.61, at: NOW },
      ],
    });
  };
  return { load, asked };
}
const homeRows = async (contracts: LoadedContract[]): Promise<GameVenueRow[]> =>
  (await gameVenueRows(GAME, null, loader(contracts).load, NOW)).venues.filter(
    (r) => r.outcome === "home",
  );
const one = async (c: LoadedContract): Promise<GameVenueRow> => {
  const [r, ...rest] = await homeRows([c]);
  assert.ok(r);
  assert.equal(rest.length, 0);
  return r;
};
const NOTHING = {
  netPrice: UNAVAILABLE,
  source: UNAVAILABLE,
  freshness: UNAVAILABLE,
  contractId: null,
  bookReceivedAt: null,
  sizeContracts: null,
};

void test("a fresh book: net price after fees, source, freshness, verdict and label", async () => {
  const r = await one(loaded("a"));
  // 10 at 0.42, plus 5% × 10 × 0.42 × 0.58 = 0.1218: 4.3218 over 10 contracts.
  assert.equal(r.netPrice, 0.43218);
  assert.deepEqual(
    { ...r, netPrice: 0 },
    {
      outcome: "home",
      venue: "polymarket",
      equivalence: "anchor",
      restriction: "permitted_with_conditions",
      netPrice: 0,
      source: "polymarket-intl",
      freshness: "fresh",
      reason:
        "commercial use has conditions for polymarket-intl (registry commercial: permitted_with_conditions)",
      contractId: "a",
      bookReceivedAt: "2027-01-10T17:59:30.000Z",
      sizeContracts: GAME_ROW_SIZE,
    },
  );
});

void test("anything short of a fresh, complete, fee-inclusive fill has no net price, and says why", async () => {
  const cases: [string, Partial<LoadedContract>, RegExp, GameVenueRow["freshness"]][] = [
    ["stale", { receivedAt: NOW - 400_000 }, /not confirmed recently enough/, "stale"],
    ["after as-of", { venueTs: NOW + 1 }, /timestamped by the venue after/, "stale"],
    ["no book", { book: null }, /no book at as_of/, UNAVAILABLE],
    [
      "crossed",
      { book: book([["0.50", "50"]], [["0.42", "50"]]) },
      /best bid is at or above/,
      UNAVAILABLE,
    ],
    ["partial", { book: book([], [["0.42", "4"]]) }, /fills only part of the size/, "fresh"],
    [
      "bad level",
      { book: { bids: [], asks: [{ price: { prob: 1.2 }, sizeContracts: 5 }] } as never },
      /levels that cannot be used/,
      UNAVAILABLE,
    ],
    ["feed", { feedStaleReasons: ["no heartbeat for 90 s"] }, /feed did not confirm/, "stale"],
    ["unknown fee type", { feeType: "fees_v3" }, /no fee rules for the contract's/, "fresh"],
    [
      "undocumented fee",
      {
        feeVersions: [
          feeVersion({
            feeTypes: { [FEE_TYPE]: { ...feeVersion().feeTypes[FEE_TYPE], exponent: 2 } as never },
          }),
        ],
      },
      /outside the documented formula/,
      "fresh",
    ],
    [
      "a reason with no words of its own",
      {
        feeVersions: [
          feeVersion({ other: [{ name: "levy 7", scope: "per_trade", usd: null } as never] }),
        ],
      },
      /a fee could not be computed/,
      "fresh",
    ],
    [
      "partial, with unreviewed fees",
      {
        book: book([], [["0.42", "4"]]),
        feeVersions: [feeVersion({ review: "unreviewed" as never })],
      },
      /only part of the size; the fee schedule in force has not been reviewed/,
      "fresh",
    ],
    ["no fees", { feeVersions: [] }, /no fee schedule in force/, "fresh"],
    [
      "unreviewed fees",
      { feeVersions: [feeVersion({ review: "unreviewed" as never })] },
      /has not been reviewed/,
      "fresh",
    ],
  ];
  for (const [name, over, why, freshness] of cases) {
    const r = await one(loaded("a", over));
    assert.equal(r.netPrice, UNAVAILABLE, name);
    assert.equal(r.sizeContracts, null, name);
    assert.match(r.reason ?? "", why, name);
    assert.equal(r.freshness, freshness, name);
    assert.doesNotMatch(r.reason ?? "", /\d/, `${name}: a figure the answer check would accept`);
  }
});

void test("a contract both not equivalent and stale: the freshness and the reason both say stale", async () => {
  const differs = (s: ContractSpec): ContractSpec => ({
    ...s,
    settlement: { ...s.settlement, noOutcomeHandling: known("the stake is returned", "venue_api") },
  });
  for (const over of [
    { receivedAt: NOW - 400_000 },
    { receivedAt: NOW + 1 },
    { venueTs: NOW + 1 },
    { feedStaleReasons: ["book_stale"] },
  ]) {
    const r = (await homeRows([loaded("a"), loaded("b", over, differs)]))[1];
    assert.equal(r.equivalence, "not_equivalent");
    assert.equal(r.freshness, "stale", JSON.stringify(over));
    assert.match(r.reason ?? "", /not equivalent.*(?:book|feed)/);
  }
  // No book at all is not a stale one, whatever the feed says.
  const none = await one(
    loaded("a", { book: null, receivedAt: null, feedStaleReasons: ["no_book"] }),
  );
  assert.equal(none.freshness, UNAVAILABLE);
});

void test("the USD and USDC note reaches the row: whole beside a price, without figures beside none", async () => {
  const usdc = (over: Partial<LoadedContract> = {}) => ({
    ...loaded("b", over),
    terms: terms("polymarket", "b", { settlementCurrency: "USDC" }),
  });
  const priced = (await homeRows([loaded("a"), usdc()]))[1];
  assert.equal(priced.equivalence, "equivalent");
  assert.equal(typeof priced.netPrice, "number");
  assert.ok(priced.reason?.includes(USD_USDC_NOTE));
  const stale = (await homeRows([loaded("a"), usdc({ receivedAt: NOW - 400_000 })]))[1];
  assert.match(stale.reason ?? "", /USD and USDC are treated as equal/);
  assert.doesNotMatch(stale.reason ?? "", /\d/);
});

void test("the note explains every verdict a row can show, without figures", () => {
  for (const v of ["anchor", "equivalent", "not_equivalent", "ambiguous", "no_verdict"])
    assert.ok(GAME_ROWS_NOTE.includes(`'${v}'`), v);
  assert.doesNotMatch(GAME_ROWS_NOTE, /\d/);
});

void test("contracts that differ only in no-outcome handling: marked, and no price beside the verdict", async () => {
  const differs = (s: ContractSpec): ContractSpec => ({
    ...s,
    settlement: { ...s.settlement, noOutcomeHandling: known("the stake is returned", "venue_api") },
  });
  const cheap = { book: book([["0.10", "50"]], [["0.12", "50"]]) };
  const rows = await homeRows([loaded("a"), loaded("b", cheap, differs)]);
  assert.deepEqual(
    rows.map((r) => [r.contractId, r.equivalence, typeof r.netPrice]),
    [
      ["a", "anchor", "number"],
      ["b", "not_equivalent", "string"],
    ],
  );
  assert.match(rows[1]?.reason ?? "", /not equivalent: differs on/);
});

void test("only the loader's venues are asked for: a Kalshi contract handed back is dropped", async () => {
  const { load, asked } = loader([loaded("a"), loaded("K-1", {}, undefined, "kalshi")]);
  const out = await gameVenueRows(GAME, null, load, NOW);
  assert.deepEqual(asked, [
    { outcome: "home", venues: ["polymarket"] },
    { outcome: "away", venues: ["polymarket"] },
  ]);
  assert.doesNotMatch(JSON.stringify(out), /kalshi|K-1/i);
});

void test("a reference price is never a venue row, and an outcome without a contract says so", async () => {
  const { venues } = await gameVenueRows(GAME, null, loader([loaded("a")]).load, NOW);
  assert.doesNotMatch(JSON.stringify(venues), /0\.61|the-odds-api/);
  assert.deepEqual(
    venues.map((r) => [r.outcome, r.venue]),
    [
      ["home", "polymarket"],
      ["away", "polymarket"],
    ],
  );
  const away = venues.filter((r) => r.outcome === "away");
  assert.equal(away.length, 1);
  assert.equal(away[0]?.netPrice, UNAVAILABLE);
  assert.match(away[0].reason ?? "", /no contract for this outcome on the venue/);
});

void test("the approved model destination: Polymarket's rows are given, and Kalshi is not asked for or shown", async () => {
  const { load, asked } = loader([loaded("a"), loaded("K-1", {}, undefined, "kalshi")]);
  const out = await gameVenueRows(GAME, "anthropic", load, NOW);
  assert.deepEqual(asked, [
    { outcome: "home", venues: ["polymarket"] },
    { outcome: "away", venues: ["polymarket"] },
  ]);
  assert.deepEqual(
    out.venues.map((r) => [r.outcome, r.venue, r.netPrice, r.source]),
    [
      ["home", "polymarket", 0.43218, "polymarket-intl"],
      ["away", "polymarket", UNAVAILABLE, "polymarket-intl"],
    ],
  );
  assert.doesNotMatch(JSON.stringify(out), /kalshi|K-1/i);
});

void test("any other model destination: every row is withheld and the loader is never called", async () => {
  for (const destination of ["another-provider", ""]) {
    const { load, asked } = loader([loaded("a")]);
    const out = await gameVenueRows(GAME, destination, load, NOW);
    assert.deepEqual(asked, [], destination);
    assert.deepEqual(
      out.venues.map(({ reason, ...r }) => (assert.ok(reason), r)),
      ["home", "away"].map((outcome) => ({
        outcome,
        venue: "polymarket",
        restriction: "restricted",
        equivalence: "no_verdict",
        ...NOTHING,
      })),
    );
    assert.doesNotMatch(JSON.stringify(out), /\d|polymarket-intl/, "a number, time or source");
  }
});

void test("a row whose rights entry is missing or denied shows nothing, whatever the row holds", async () => {
  const c = await runComparison(
    { gameId: GAME, outcome: "home", side: "buy", sizeContracts: GAME_ROW_SIZE },
    { venues: ["polymarket"], inferenceDestination: null, load: loader([loaded("a")]).load },
    NOW,
  );
  for (const rights of [[], c.rights.map((r) => ({ ...r, usable: false }))]) {
    const [r] = venueRowsOf({ ...c, rights });
    assert.equal(r.restriction, "restricted");
    assert.deepEqual({ ...r, ...NOTHING }, r);
  }
});

void test("a loader that fails is a reason, without the error's own text", async () => {
  const load: ComparisonLoader = () => Promise.reject(new Error("postgres://secret"));
  const { venues } = await gameVenueRows(GAME, null, load, NOW);
  for (const r of venues) {
    assert.equal(r.netPrice, UNAVAILABLE);
    assert.match(r.reason ?? "", /venue data could not be loaded/);
  }
  assert.doesNotMatch(JSON.stringify(venues), /secret/);
});
