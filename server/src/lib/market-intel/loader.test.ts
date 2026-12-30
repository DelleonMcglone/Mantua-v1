import assert from "node:assert/strict";
import { test } from "node:test";
import type { DB } from "../../db/client.ts";
import type { GameComparison, PlatformMarket } from "../aggregator/types.ts";
import { known } from "../contract-spec/field.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { executableView } from "../venue-data/executable-view.ts";
import type { ContractView } from "../venue-data/market-view.ts";
import { STALE_MS } from "../venue-data/read.ts";
import { compareVenues, MAX_STALE_MS } from "./compare.ts";
import { compareContracts } from "./equivalence.ts";
import { EXPIRY, FEE_TYPE, feeVersion, spec, START, terms } from "./fixtures-fake.ts";
import { listingComparisonLoader, NO_RULES } from "./listing-loader.ts";
import { storedComparisonLoader, type StoredReaders } from "./loader.ts";
import {
  runComparison,
  type ComparisonToolDeps,
  type ComparisonToolInput,
  type ComparisonToolResult,
} from "./tool.ts";
import type { RightsReader } from "./venue-rights.ts";

const NOW = Date.parse("2027-01-10T18:00:00Z");
const GAME = "synthetic-game-1";
const INPUT: ComparisonToolInput = { gameId: GAME, outcome: "home", side: "buy", sizeContracts: 5 };
const NO_DB = {} as unknown as DB;

type Row = [string, string][];
interface Stored {
  venue: "polymarket" | "kalshi";
  mapping: string;
  outcome: ContractView["mapping"]["outcome"];
  status: ContractView["status"];
  unreviewed: boolean;
  bookVenue: string;
  viewVenue: "polymarket" | "kalshi";
  noSpec: boolean;
  edit: (s: ContractSpec) => ContractSpec;
  book: { bids: unknown; asks: unknown } | null;
  venueTs: number;
  receivedAt: number;
  heartbeat: number;
  topAsk: number | null;
  startsAt: number | null;
}
const BIDS: Row = [["0.40", "5"]];
const ASKS: Row = [
  ["0.42", "3"],
  ["0.45", "7"],
];
const stored = (over: Partial<Stored> = {}): Stored => ({
  venue: "polymarket",
  mapping: "mapped",
  outcome: { kind: "winner", teamKey: "syn:HOM" },
  status: "open",
  unreviewed: false,
  bookVenue: "polymarket",
  viewVenue: "polymarket",
  noSpec: false,
  edit: (s) => s,
  book: { bids: BIDS, asks: ASKS },
  venueTs: NOW - 60_000,
  receivedAt: NOW - 59_000,
  heartbeat: NOW - 10_000,
  topAsk: null,
  startsAt: START,
  ...over,
});
const AWAY = stored({ outcome: { kind: "winner", teamKey: "syn:AWY" } });

/** The stored readers over contracts held in memory: "a" and "b" of one market, by default home and away. */
function readers(rows: Record<string, Stored>, over: Partial<StoredReaders> = {}) {
  const asked: string[] = [];
  const get = (id: string): Stored => {
    const s = rows[id] as Stored | undefined;
    if (!s) throw new Error(`no ${id}`);
    return s;
  };
  const bookRow = (id: string) => {
    const s = get(id);
    return s.book === null
      ? null
      : {
          ...s.book,
          venue: s.bookVenue,
          venueTs: new Date(s.venueTs),
          receivedAt: new Date(s.receivedAt),
        };
  };
  const views = (venues?: readonly string[]) =>
    Object.entries(rows)
      .filter(([, s]) => venues?.includes(s.venue) ?? true)
      .map(([contractId, s]) => ({
        contract: { venue: s.venue, contractId, marketId: "m", marketKind: "moneyline" },
        mapping: { status: s.mapping, outcome: s.outcome },
        status: s.status,
      }));
  const r = {
    crossVenue: (_d: DB, gameId: string, _t: number, _s: unknown, venues?: readonly string[]) => {
      asked.push(`crossVenue ${String(venues)}`);
      return Promise.resolve(
        gameId === GAME
          ? {
              homeTeamKey: "syn:HOM",
              awayTeamKey: "syn:AWY",
              consensus: { pHome: 0.61, asOf: NOW - 5_000, books: 9 },
            }
          : null,
      );
    },
    market: (_d: DB, _g: string, _t: number, venues?: readonly string[]) => {
      asked.push(`market ${String(venues)}`);
      return Promise.resolve({ contracts: views(venues) });
    },
    spec: (_d: DB, id: string) => {
      asked.push(`spec ${id}`);
      const s = get(id);
      const base = spec("polymarket", id);
      const own: ContractSpec = {
        ...base,
        identity: { ...base.identity, outcome: s.outcome },
        trading: { ...base.trading, lastTradingTime: known("2027-01-10T23:00:00Z", "venue_api") },
      };
      return Promise.resolve(
        s.noSpec ? null : { spec: s.edit(own), reviewStatus: "initial", complete: true },
      );
    },
    executable: (_d: DB, id: string, side: "buy" | "sell", size: number, at: number) => {
      const s = get(id);
      const b = bookRow(id);
      return Promise.resolve(
        executableView(
          {
            contractId: id,
            venue: s.viewVenue,
            book: b && {
              venueTs: s.venueTs,
              receivedAt: s.receivedAt,
              hash: null,
              source: "rest",
              bids: b.bids as Row,
              asks: b.asks as Row,
            },
            top:
              s.topAsk === null
                ? null
                : { receivedAt: s.receivedAt + 1, bestBid: 0.4, bestAsk: s.topAsk },
            heartbeat: { at: s.heartbeat, staleContractIds: [] },
          },
          side,
          size,
          at,
          STALE_MS.polymarket,
        ),
      );
    },
    book: (_d: DB, id: string) => Promise.resolve(bookRow(id)),
    feeVersions: () => Promise.resolve([feeVersion()]),
    unreviewedChange: (_d: DB, venue: string, id: string) =>
      Promise.resolve(venue === get(id).venue && get(id).unreviewed),
    starts: (_d: DB, _v: string, ids: string[]) =>
      Promise.resolve(new Map(ids.map((id) => [id, get(id).startsAt]))),
    ...over,
  } as unknown as StoredReaders;
  return { r, asked };
}
const load = async (rows: Record<string, Stored>, input = INPUT, venues = ["polymarket"]) => {
  const { r } = readers(rows);
  const l = await storedComparisonLoader(NO_DB, r)(input, venues, NOW);
  if (l === null) throw new Error("no game");
  return l;
};
/** The comparison over the loader, for no model provider, under the registries as they stand. */
const compare = (
  rows: Record<string, Stored>,
  over: Partial<ComparisonToolDeps> = {},
  read: Partial<StoredReaders> = {},
) => {
  const { r, asked } = readers(rows, read);
  return {
    asked,
    result: runComparison(
      INPUT,
      {
        venues: ["polymarket"],
        inferenceDestination: null,
        load: storedComparisonLoader(NO_DB, r),
        ...over,
      },
      NOW,
    ),
  };
};
const only = (o: ComparisonToolResult) => {
  const x = o.rows.filter((r) => r.label === "executable");
  assert.equal(x.length, 1);
  if (!x[0]) throw new Error("no row");
  return x[0];
};

void test("the asked outcome's contract is loaded with its terms, its book, its times and its fees", async () => {
  const l = await load({ a: stored(), b: AWAY });
  assert.deepEqual(l.setAside, []);
  assert.equal(l.contracts.length, 1);
  const c = l.contracts[0];
  assert.ok(c);
  const { spec: own, ...rest } = c.terms;
  assert.equal(own.identity.contractId, "a");
  assert.deepEqual(rest, {
    league: "syn",
    outcomes: "two_way",
    leg: null,
    settlementCurrency: "pUSD",
    expiryMs: EXPIRY,
    startsAtMs: START,
  });
  assert.equal(c.book?.asks.length, 2);
  assert.deepEqual(
    [c.venueTs, c.receivedAt, c.staleMs, c.feedStaleReasons, c.feeType],
    [NOW - 60_000, NOW - 59_000, MAX_STALE_MS, [], FEE_TYPE],
  );
  const away = await load({ a: stored(), b: AWAY }, { ...INPUT, outcome: "away" });
  assert.deepEqual(
    away.contracts.map((x) => x.terms.spec.identity.contractId),
    ["b"],
  );
  assert.equal(away.references[0]?.price, 0.39);
  // a market without a Draw has no Draw contract, and the consensus says nothing about one
  assert.deepEqual(await load({ a: stored(), b: AWAY }, { ...INPUT, outcome: "draw" }), {
    contracts: [],
    references: [],
  });
});

void test("through the tool: one venue is priced, the consensus is a reference only, and nothing is named or ranked", async () => {
  const o = await compare({ a: stored(), b: AWAY }).result;
  const a = only(o);
  assert.equal(a.status, "ok");
  // the numbers of compare.test.ts: 3 @ 0.42 + 2 @ 0.45, fee 0.06129
  assert.equal(a.quote?.netUsd, 2.22129);
  assert.equal(o.comparison.best, null);
  assert.deepEqual(o.comparison.ranked, []);
  // the-odds-api may be shown (D-204): its price is context, never a venue's row
  const ref = o.rows.find((r) => r.label === "reference");
  assert.ok(ref?.label === "reference");
  assert.deepEqual(
    [ref.status, ref.price, ref.at, ref.sourceId],
    ["ok", 0.61, "2027-01-10T17:59:55.000Z", "the-odds-api"],
  );
});

void test("Kalshi is never read, even when the caller asks for it and every right is granted", async () => {
  const everything: RightsReader = {
    known: () => true,
    display: () => "authorized",
    commercial: () => ({ decision: "approved", basis: "synthetic" }),
    inference: () => "authorized",
  };
  const rows = { a: stored(), b: AWAY, k: stored({ venue: "kalshi" }) };
  const { asked, result } = compare(rows, {
    venues: ["polymarket", "kalshi"],
    rights: everything,
  });
  const o = await result;
  assert.deepEqual(asked, ["crossVenue polymarket", "market polymarket", "spec a"]);
  const k = o.rows.find((r) => r.label === "executable" && r.venue === "kalshi");
  assert.ok(k?.label === "executable");
  assert.deepEqual([k.status, k.quote, k.receivedAt, k.contractId], ["missing", null, null, null]);
  assert.equal(o.comparison.best, null);
  const alone = readers(rows);
  assert.deepEqual(await storedComparisonLoader(NO_DB, alone.r)(INPUT, ["kalshi"], NOW), {
    contracts: [],
    references: [],
  });
  assert.deepEqual(alone.asked, []);
});

void test("for the approved model provider: Polymarket and the consensus are given, Kalshi is denied and never read", async () => {
  const { asked, result } = compare(
    { a: stored(), b: AWAY, k: stored({ venue: "kalshi" }) },
    { venues: ["polymarket", "kalshi"], inferenceDestination: "anthropic" },
  );
  const o = await result;
  assert.deepEqual(asked, ["crossVenue polymarket", "market polymarket", "spec a"]);
  assert.deepEqual(
    o.rows.map((r) => [r.label, r.status]),
    [
      ["executable", "ok"],
      ["reference", "ok"],
      ["executable", "restricted"],
    ],
  );
  const k = o.rows.find((r) => r.label === "executable" && r.venue === "kalshi");
  assert.ok(k?.label === "executable");
  assert.deepEqual([k.quote, k.receivedAt, k.contractId], [null, null, null]);
  assert.match(k.reasons.join("; "), /sending to anthropic is prohibited/);
  assert.equal(o.comparison.best, null);
});

void test("with any other model destination every row is restricted and the stores are not read", async () => {
  const { asked, result } = compare(
    { a: stored(), b: AWAY },
    { venues: ["polymarket", "kalshi"], inferenceDestination: "another-provider" },
  );
  const o = await result;
  assert.deepEqual(asked, []);
  assert.ok(o.rows.length === 2 && o.rows.every((r) => r.status === "restricted"));
  assert.ok(o.rights.every((r) => r.source === null));
});

void test("a stale, moved, closed, crossed, future or unreadable book shows no price", async () => {
  const cases: [string, Partial<Stored>, string, RegExp][] = [
    ["no book", { book: null }, "missing", /no book at as_of/],
    ["old book", { receivedAt: NOW - MAX_STALE_MS - 1 }, "stale", /threshold 300000 ms/],
    ["feed silent", { heartbeat: NOW - 120_001 }, "stale", /feed_not_confirmed/],
    ["top moved since", { topAsk: 0.6 }, "stale", /book_older_than_top/],
    ["market closed", { status: "closed" }, "stale", /market status is closed/],
    ["status never seen", { status: null }, "stale", /market status is not known/],
    ["venue time after as_of", { venueTs: NOW + 1 }, "stale", /after as_of/],
    ["received after as_of", { receivedAt: NOW + 1 }, "stale", /after as_of/],
    ["crossed", { book: { bids: [["0.50", "5"]], asks: ASKS } }, "missing", /best bid is at/],
    [
      "a level that is not a number",
      { book: { bids: BIDS, asks: [["NaN", "3"], ...ASKS] } },
      "missing",
      /a stored level could not be read/,
    ],
    [
      "a negative size",
      { book: { bids: BIDS, asks: [["0.41", "-3"], ...ASKS] } },
      "missing",
      /a stored level could not be read/,
    ],
  ];
  for (const [name, over, status, why] of cases) {
    const o = await compare({ a: stored(over), b: AWAY }).result;
    const a = only(o);
    assert.equal(a.status, status, name);
    assert.match(a.reasons.join("; "), why, name);
    assert.equal(a.quote, null, name);
    assert.equal(o.comparison.best, null, name);
  }
  // a book replaced between the two reads is not used
  const raced = await compare(
    { a: stored(), b: AWAY },
    {},
    {
      book: (() =>
        Promise.resolve({
          bids: BIDS,
          asks: ASKS,
          venue: "polymarket",
          venueTs: new Date(NOW - 1),
          receivedAt: new Date(NOW - 1),
        })) as unknown as StoredReaders["book"],
    },
  ).result;
  assert.match(only(raced).reasons.join("; "), /changed while it was read/);
  assert.equal(only(raced).quote, null);
});

void test("a contract whose rules or match are not settled is set aside with the reason and no price", async () => {
  const other = (over: Partial<ContractSpec["identity"]>) => ({
    edit: (s: ContractSpec): ContractSpec => ({ ...s, identity: { ...s.identity, ...over } }),
  });
  const cases: [string, Partial<Stored>, RegExp][] = [
    ["in review", { mapping: "review" }, /awaits the owner's review/],
    ["outcome not read", { outcome: null }, /YES pays on is not known/],
    ["no spec", { noSpec: true }, /no contract spec/],
    ["rules changed", { unreviewed: true }, /rules changed/],
    ["spec for another game", other({ canonicalGameId: "synthetic-game-2" }), /disagree/],
    ["spec with another home team", other({ homeTeamKey: "syn:XXX" }), /disagree/],
    ["spec with another away team", other({ awayTeamKey: "syn:XXX" }), /disagree/],
    [
      "spec on the other team",
      other({ outcome: { kind: "winner", teamKey: "syn:AWY" } }),
      /disagree/,
    ],
    ["spec without an outcome", other({ outcome: null }), /disagree/],
    ["spec of another contract", other({ contractId: "z" }), /disagree/],
    ["another venue's spec", other({ venue: "kalshi" }), /spec is another venue's/],
    ["another venue's book", { bookVenue: "kalshi" }, /book is another venue's/],
    ["another venue's view", { viewVenue: "kalshi" }, /book is another venue's/],
  ];
  for (const [name, over, why] of cases) {
    const o = await compare({ a: stored(over), b: AWAY }).result;
    const a = only(o);
    assert.equal(a.status, "ambiguous", name);
    assert.equal(a.contractId, "a", name);
    assert.match(a.reasons.join("; "), why, name);
    assert.deepEqual([a.quote, a.venueTs, a.receivedAt], [null, null, null], name);
  }
});

void test("the loader's terms: equivalent only to a contract on the same terms, currency and no-outcome rule included", async () => {
  const c = (await load({ a: stored(), b: AWAY })).contracts[0];
  assert.ok(c);
  const mine = { ...c.terms, league: "nfl" };
  const same = { settlementCurrency: "pUSD" };
  const judge = (t: ReturnType<typeof terms>) => {
    const equivalence = compareContracts(mine, t);
    const row = {
      kind: "book",
      venue: "polymarket",
      contractId: "a",
      book: c.book,
      venueTs: c.venueTs,
      receivedAt: c.receivedAt,
      staleMs: c.staleMs,
      feeVersions: c.feeVersions,
      feeType: c.feeType,
      equivalence: "anchor",
    } as const;
    const theirs = { ...row, venue: "kalshi", contractId: "s", equivalence } as const;
    const asks = c.book?.asks.slice(0, 1).map((l) => ({ ...l, sizeContracts: 9 })) ?? [];
    return {
      verdict: equivalence.verdict,
      best: compareVenues({
        side: "buy",
        sizeContracts: 5,
        asOf: NOW,
        anchorContractId: "a",
        quotes: [row, { ...theirs, book: { bids: [], asks } }],
      }).comparison.best,
    };
  };
  const yes = judge(terms("kalshi", "s", same));
  assert.equal(yes.verdict, "equivalent");
  assert.equal(yes.best?.contractId, "s");
  // the two differ only in what happens when no outcome applies
  const no = judge(
    terms("kalshi", "s", same, (s) => ({
      ...s,
      settlement: { ...s.settlement, noOutcomeHandling: known("refund at cost", "rules_text") },
    })),
  );
  assert.deepEqual(no, { verdict: "not_equivalent", best: null });
  // pUSD is not covered by the USD and USDC decision
  for (const settlementCurrency of ["USD", "USDC"])
    assert.deepEqual(judge(terms("kalshi", "s", { settlementCurrency })), {
      verdict: "not_equivalent",
      best: null,
    });
});

void test("two outcomes only for a market of exactly two contracts, a league only when both teams carry it", async () => {
  const outcomes = async (rows: Record<string, Stored>) =>
    (await load(rows)).contracts[0]?.terms.outcomes;
  assert.equal(await outcomes({ a: stored(), b: AWAY }), "two_way");
  // a third contract on the market, whatever it pays on, and a missing side
  assert.equal(await outcomes({ a: stored(), b: AWAY, c: AWAY }), null);
  assert.equal(await outcomes({ a: stored(), b: AWAY, c: stored({ outcome: null }) }), null);
  assert.equal(await outcomes({ a: stored() }), null);
  const league = async (homeTeamKey: string, awayTeamKey: string) => {
    const { r } = readers(
      {
        a: stored({
          outcome: { kind: "winner", teamKey: homeTeamKey },
          edit: (s) => ({ ...s, identity: { ...s.identity, homeTeamKey, awayTeamKey } }),
        }),
      },
      {
        crossVenue: (() =>
          Promise.resolve({
            homeTeamKey,
            awayTeamKey,
            consensus: null,
          })) as unknown as StoredReaders["crossVenue"],
      },
    );
    const l = await storedComparisonLoader(NO_DB, r)(INPUT, ["polymarket"], NOW);
    assert.equal(l?.contracts.length, 1);
    return l.contracts[0]?.terms.league;
  };
  assert.equal(await league("nfl:HOM", "nfl:AWY"), "nfl");
  for (const [h, a] of [
    ["nfl:HOM", "nba:AWY"],
    ["HOM", "AWY"],
    [":HOM", ":AWY"],
    ["nfl:HOM", "AWY"],
  ] as const)
    assert.equal(await league(h, a), null, `${h} ${a}`);
});

void test("a failed read, an unknown game and malformed input give a fixed reason and no price", async () => {
  const secret = "postgres://user:secret@host";
  for (const name of [
    "crossVenue",
    "market",
    "spec",
    "executable",
    "book",
    "feeVersions",
    "starts",
    "unreviewedChange",
  ]) {
    const o = await compare(
      { a: stored(), b: AWAY },
      {},
      { [name]: () => Promise.reject(new Error(secret)) },
    ).result;
    assert.equal(o.comparison.reason, "venue data could not be loaded", name);
    assert.doesNotMatch(JSON.stringify(o), /secret/);
  }
  const { r, asked } = readers({ a: stored() });
  const run = storedComparisonLoader(NO_DB, r);
  assert.equal(await run({ ...INPUT, gameId: "no-such-game" }, ["polymarket"], NOW), null);
  asked.length = 0;
  for (const now of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.7e18, "1" as unknown as number])
    await assert.rejects(async () => run(INPUT, ["polymarket"], now), /as_of must be a time/);
  for (const size of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, 0.001, "5" as unknown as number])
    await assert.rejects(
      async () => run({ ...INPUT, sizeContracts: size }, ["polymarket"], NOW),
      /size is not one/,
    );
  assert.deepEqual(asked, []);
});

const listed = (over: Record<string, unknown> = {}): GameComparison => {
  const row = (platform: string, priceBps: number) => ({
    platform,
    status: "ok",
    marketId: `${platform}-market`,
    priceBps,
    priceBasis: `${platform} quoted price`,
    priceAsOf: new Date(NOW - 5_000).toISOString(),
  });
  return {
    providerEventId: GAME,
    side: "home",
    phase: "pregame",
    platforms: [
      row("mantua", 5_111),
      row("polymarket", 5_222),
      row("kalshi", 5_333),
    ] as unknown as PlatformMarket[],
    ...over,
  } as GameComparison;
};

void test("user stack: a listing gives a reference price only, and Kalshi's row is not repeated", async () => {
  const run = (g: GameComparison | null) =>
    runComparison(
      INPUT,
      {
        venues: ["polymarket"],
        inferenceDestination: null,
        load: listingComparisonLoader(() => Promise.resolve(g)),
      },
      NOW,
    );
  const o = await run(listed());
  assert.deepEqual(
    [only(o).status, only(o).reasons, only(o).quote],
    ["ambiguous", [NO_RULES], null],
  );
  const ref = o.rows.find((r) => r.label === "reference");
  assert.ok(ref?.label === "reference");
  assert.deepEqual([ref.status, ref.price, ref.at], ["ok", 0.5222, "2027-01-10T17:59:55.000Z"]);
  assert.equal(o.comparison.best, null);
  assert.deepEqual(o.comparison.ranked, []);
  assert.doesNotMatch(JSON.stringify(o), /kalshi|5111|5333|0\.51|0\.53/i);
  // a quote is shown for as long as a book would be
  for (const [age, status] of [
    [MAX_STALE_MS, "ok"],
    [MAX_STALE_MS + 1, "missing"],
    [NOW - Date.parse("2020-01-10T18:00:00Z"), "missing"],
  ] as const) {
    const g = listed();
    const priceAsOf = new Date(NOW - age).toISOString();
    const x = (
      await run({ ...g, platforms: g.platforms.map((p) => ({ ...p, priceAsOf })) })
    ).rows.find((r) => r.label === "reference");
    assert.ok(x?.label === "reference");
    assert.equal(x.status, status, priceAsOf);
    assert.equal(x.price === null, status === "missing", priceAsOf);
    if (status === "missing") assert.match(x.reasons.join(), /limit 300000 ms/);
  }
  // another game or side, a finished game, no game
  assert.match(
    (await run(listed({ side: "away" }))).comparison.reason ?? "",
    /could not be loaded/,
  );
  assert.match(
    (await run(listed({ providerEventId: "other" }))).comparison.reason ?? "",
    /could not be loaded/,
  );
  assert.equal((await run(listed({ phase: "final" }))).rows.length, 1);
  assert.equal(only(await run(null)).status, "missing");
  // a price or a time that is not one is not shown
  for (const bad of [
    { priceBps: Number.NaN },
    { priceBps: -1 },
    { priceBps: "5222" },
    { priceAsOf: null },
    { priceAsOf: "x" },
  ]) {
    const g = listed();
    const platforms = g.platforms.map((p) => ({ ...p, ...bad })) as PlatformMarket[];
    const x = (await run({ ...g, platforms })).rows.find((r) => r.label === "reference");
    assert.ok(x?.label === "reference");
    assert.deepEqual([x.status, x.price, x.at], ["missing", null, null], JSON.stringify(bad));
  }
});
