import assert from "node:assert/strict";
import { test } from "node:test";
import { known, unknown } from "../contract-spec/field.ts";
import type { ContractSpec } from "../contract-spec/model.ts";
import { LEAGUE_REGISTRY } from "../schedule/registry.ts";
import {
  compareContracts,
  DIMENSIONS,
  USD_USDC_NOTE,
  type ContractEquivalence,
} from "./equivalence.ts";
import { drawSpec, EXPIRY, START, terms } from "./fixtures-fake.ts";
import { expiryFromSpec, legOf } from "./terms.ts";

const A = terms("polymarket", "a");
const B = terms("kalshi", "b");
const status = (r: ContractEquivalence, d: (typeof DIMENSIONS)[number]) =>
  r.dimensions.find((x) => x.dimension === d)?.status;
const differing = (r: ContractEquivalence) =>
  r.dimensions.filter((d) => d.status === "differs").map((d) => d.dimension);
const unknownOn = (r: ContractEquivalence) =>
  r.dimensions.filter((d) => d.status === "unknown").map((d) => d.dimension);
const awayLeg = (s: ContractSpec): ContractSpec => ({
  ...s,
  identity: { ...s.identity, outcome: { kind: "winner", teamKey: "syn:AWY" } },
});

void test("two-outcome leagues: identical terms are equivalent on every dimension", () => {
  for (const league of ["nfl", "nba", "wnba", "mlb", "nhl", "ncaaf", "ncaam", "ncaaw"]) {
    const r = compareContracts(
      terms("polymarket", "a", { league }),
      terms("kalshi", "b", { league }),
    );
    assert.equal(r.verdict, "equivalent", league);
    assert.deepEqual(
      r.dimensions.map((d) => [d.dimension, d.status]),
      DIMENSIONS.map((d) => [d, "match"]),
      league,
    );
    assert.ok(
      r.dimensions.every((d) => d.reasons.length > 0),
      "every dimension says what matched",
    );
  }
});

void test("every league of the schedule registry can be compared; an unlisted one is ambiguous", () => {
  assert.equal(LEAGUE_REGISTRY.length, 17);
  for (const l of LEAGUE_REGISTRY) {
    const outcomes = l.sportId === "soccer" ? "three_way" : "two_way";
    const r = compareContracts(
      terms("polymarket", "a", { league: l.leagueId, outcomes }),
      terms("kalshi", "b", { league: l.leagueId, outcomes }),
    );
    assert.equal(r.verdict, "equivalent", l.leagueId);
  }
  const r = compareContracts(
    terms("polymarket", "a", { league: "xfl" }),
    terms("kalshi", "b", { league: "xfl" }),
  );
  assert.equal(r.verdict, "ambiguous");
  assert.deepEqual(unknownOn(r), ["market_identity"]);
});

void test("three-outcome soccer: the same leg matches, the Draw is its own leg", () => {
  const soccer = { league: "epl", outcomes: "three_way" } as const;
  const home = (v: "polymarket" | "kalshi", id: string) => terms(v, id, soccer);
  const draw = (v: "polymarket" | "kalshi", id: string) =>
    terms(v, id, { ...soccer, leg: "draw" }, drawSpec);
  assert.equal(
    compareContracts(home("polymarket", "a"), home("kalshi", "b")).verdict,
    "equivalent",
  );
  assert.equal(
    compareContracts(draw("polymarket", "a"), draw("kalshi", "b")).verdict,
    "equivalent",
  );
  assert.equal(legOf(draw("polymarket", "a")), "draw");

  const mixed = compareContracts(home("polymarket", "a"), draw("kalshi", "b"));
  assert.equal(mixed.verdict, "not_equivalent");
  assert.ok(differing(mixed).includes("market_identity"));

  const awayVsHome = compareContracts(
    home("polymarket", "a"),
    terms("kalshi", "b", soccer, awayLeg),
  );
  assert.equal(awayVsHome.verdict, "not_equivalent");
  assert.deepEqual(differing(awayVsHome), ["market_identity"]);
});

void test("soccer: a three-outcome contract against a two-outcome one is not equivalent", () => {
  const r = compareContracts(
    terms("polymarket", "a", { league: "laliga", outcomes: "three_way" }),
    terms("kalshi", "b", { league: "laliga", outcomes: "two_way" }),
  );
  assert.equal(r.verdict, "not_equivalent");
  assert.deepEqual(differing(r), ["payout"]);
});

void test("a Draw that does not fit its market is ambiguous, never equivalent", () => {
  const twoWay = { league: "epl", outcomes: "two_way", leg: "draw" } as const;
  const r = compareContracts(
    terms("polymarket", "a", twoWay, drawSpec),
    terms("kalshi", "b", twoWay, drawSpec),
  );
  assert.equal(r.verdict, "ambiguous");
  // a Draw whose level-game rule pays half is not a Draw contract as described
  const half = { league: "epl", outcomes: "three_way", leg: "draw" } as const;
  const noOutcome = (s: ContractSpec): ContractSpec => ({
    ...s,
    identity: { ...s.identity, outcome: null },
  });
  const r2 = compareContracts(
    terms("polymarket", "a", half, noOutcome),
    terms("kalshi", "b", half, noOutcome),
  );
  assert.equal(r2.verdict, "ambiguous");
  assert.deepEqual(unknownOn(r2), ["payout"]);
  // a Draw given for a contract the spec maps to a team contradicts the spec
  const r3 = compareContracts(terms("polymarket", "a", half), terms("kalshi", "b", half));
  assert.equal(r3.verdict, "ambiguous");
  assert.deepEqual(unknownOn(r3), ["market_identity"]);
});

void test("overtime or extra time included on one venue only is a payout difference", () => {
  for (const league of ["nhl", "ucl"]) {
    const r = compareContracts(
      terms("polymarket", "a", { league }),
      terms("kalshi", "b", { league }, (s) => ({
        ...s,
        event: { ...s.event, overtimeIncluded: known(false, "rules_text") },
      })),
    );
    assert.equal(r.verdict, "not_equivalent", league);
    assert.deepEqual(differing(r), ["payout"], league);
  }
});

void test("a different level-game payout is a payout difference", () => {
  const r = compareContracts(
    A,
    terms("kalshi", "b", {}, (s) => ({
      ...s,
      edge: { ...s.edge, tie: known({ kind: "pays", yes: 0 }, "rules_text") },
    })),
  );
  assert.equal(r.verdict, "not_equivalent");
  assert.deepEqual(differing(r), ["payout"]);
});

void test("a different void policy is named under void_policy only", () => {
  const r = compareContracts(
    A,
    terms("kalshi", "b", {}, (s) => ({
      ...s,
      edge: {
        ...s.edge,
        postponement: known(
          { deadline: "48 hours", ifNotPlayed: { kind: "pays", yes: 0.5 } },
          "rules_text",
        ),
      },
    })),
  );
  assert.equal(r.verdict, "not_equivalent");
  assert.deepEqual(differing(r), ["void_policy"]);
  assert.match(r.summary, /void_policy/);
  const cancelled = compareContracts(
    A,
    terms("kalshi", "b", {}, (s) => ({
      ...s,
      edge: { ...s.edge, cancellation: known({ kind: "pays", yes: 0 }, "rules_text") },
    })),
  );
  assert.deepEqual(differing(cancelled), ["void_policy"]);
});

void test("a different settlement source is named under settlement_source", () => {
  const source = compareContracts(
    A,
    terms("kalshi", "b", {}, (s) => ({
      ...s,
      event: { ...s.event, resultSource: known("a consensus of news reports", "rules_text") },
    })),
  );
  assert.equal(source.verdict, "not_equivalent");
  assert.deepEqual(differing(source), ["settlement_source"]);
  // finding AU-1
  const noOutcome = compareContracts(
    A,
    terms("kalshi", "b", {}, (s) => ({
      ...s,
      settlement: { ...s.settlement, noOutcomeHandling: known("refund at cost", "venue_api") },
    })),
  );
  assert.equal(noOutcome.verdict, "not_equivalent");
  assert.deepEqual(differing(noOutcome), ["settlement_source"]);
});

void test("A4: USD and USDC are equivalent with a note the result carries; every other pair differs", () => {
  const usdc = terms("polymarket", "a", { settlementCurrency: "USDC" });
  for (const [x, y] of [
    [usdc, B],
    [A, terms("kalshi", "b", { settlementCurrency: " usdc " })],
  ] as const) {
    const r = compareContracts(x, y);
    assert.equal(r.verdict, "equivalent");
    assert.deepEqual(r.notes, [USD_USDC_NOTE]);
    assert.match(r.summary, /USD and USDC/);
    assert.match(
      r.dimensions.find((d) => d.dimension === "currency")?.reasons[0] ?? "",
      /decision 8/,
    );
  }
  // the same currency needs no note
  for (const r of [
    compareContracts(A, B),
    compareContracts(usdc, terms("kalshi", "b", { settlementCurrency: "USDC" })),
    compareContracts(terms("polymarket", "a", { settlementCurrency: " usd " }), B),
  ]) {
    assert.equal(r.verdict, "equivalent");
    assert.deepEqual(r.notes, []);
  }
  // no caller can add a pair
  const asked = { sameCurrency: [{ currencies: ["USD", "EUR"], decision: "D-test" }] } as object;
  for (const currency of ["pUSD", "USDC.e", "USDT", "EUR"]) {
    const r = compareContracts(
      terms("polymarket", "a", { settlementCurrency: currency }),
      B,
      asked,
    );
    assert.equal(r.verdict, "not_equivalent", currency);
    assert.deepEqual(differing(r), ["currency"], currency);
    assert.deepEqual(r.notes, [], currency);
  }
  const notText = terms("kalshi", "b", { settlementCurrency: 1 as unknown as string });
  assert.deepEqual(unknownOn(compareContracts(A, notText)), ["currency"]);
});

void test("A4: two different stated starts, or one not known, are ambiguous", () => {
  for (const startsAtMs of [START + 86_400_000, START + 1, null, Number.NaN, -1]) {
    const r = compareContracts(A, terms("kalshi", "b", { startsAtMs }));
    assert.equal(r.verdict, "ambiguous", String(startsAtMs));
    assert.deepEqual(unknownOn(r), ["event_time"], String(startsAtMs));
  }
});

void test("AU-1: a no-outcome rule recorded as known but blank is not a match, even with itself", () => {
  const rule = (value: unknown) => (s: ContractSpec) => ({
    ...s,
    settlement: { ...s.settlement, noOutcomeHandling: known(value as string, "venue_api") },
  });
  for (const value of ["", "  ", null, 0]) {
    const r = compareContracts(
      terms("polymarket", "a", {}, rule(value)),
      terms("kalshi", "b", {}, rule(value)),
    );
    assert.equal(r.verdict, "ambiguous", JSON.stringify(value));
    assert.deepEqual(unknownOn(r), ["settlement_source"], JSON.stringify(value));
  }
});

void test("a different expiry is not equivalent; a tolerance must be asked for", () => {
  const later = terms("kalshi", "b", { expiryMs: EXPIRY + 3_600_000 });
  const r = compareContracts(A, later);
  assert.equal(r.verdict, "not_equivalent");
  assert.deepEqual(differing(r), ["expiry"]);
  assert.equal(compareContracts(A, later, { expiryToleranceMs: 3_600_000 }).verdict, "equivalent");
  assert.equal(
    compareContracts(A, later, { expiryToleranceMs: 3_599_999 }).verdict,
    "not_equivalent",
  );
});

void test("missing terms are ambiguous, each under its own dimension", () => {
  const cases: [Parameters<typeof terms>[2], (typeof DIMENSIONS)[number]][] = [
    [{ settlementCurrency: null }, "currency"],
    [{ settlementCurrency: "  " }, "currency"],
    [{ expiryMs: null }, "expiry"],
    [{ expiryMs: Number.NaN }, "expiry"],
    [{ league: null }, "market_identity"],
    [{ outcomes: null }, "payout"],
  ];
  for (const [over, dimension] of cases) {
    const r = compareContracts(A, terms("kalshi", "b", over));
    assert.equal(r.verdict, "ambiguous", JSON.stringify(over));
    assert.deepEqual(unknownOn(r), [dimension], JSON.stringify(over));
  }
});

void test("unknown or unread spec fields are ambiguous, never equivalent", () => {
  const edits: [(s: ContractSpec) => ContractSpec, (typeof DIMENSIONS)[number]][] = [
    [(s) => ({ ...s, edge: { ...s.edge, tie: unknown("not stated") } }), "payout"],
    [(s) => ({ ...s, event: { ...s.event, overtimeIncluded: unknown("not stated") } }), "payout"],
    [(s) => ({ ...s, event: { ...s.event, definition: unknown("not stated") } }), "payout"],
    [
      (s) => ({
        ...s,
        settlement: { ...s.settlement, payoutPerContractUsd: unknown("not stated") },
      }),
      "payout",
    ],
    [(s) => ({ ...s, edge: { ...s.edge, cancellation: unknown("not stated") } }), "void_policy"],
    [(s) => ({ ...s, edge: { ...s.edge, postponement: unknown("not stated") } }), "void_policy"],
    [(s) => ({ ...s, edge: { ...s.edge, forfeit: unknown("not stated") } }), "void_policy"],
    [
      (s) => ({ ...s, event: { ...s.event, resultSource: unknown("not stated") } }),
      "settlement_source",
    ],
    [
      (s) => ({ ...s, settlement: { ...s.settlement, noOutcomeHandling: unknown("not stated") } }),
      "settlement_source",
    ],
    [
      (s) => ({ ...s, provenance: { ...s.provenance, unrecognized: ["A sentence nobody read."] } }),
      "payout",
    ],
    [(s) => ({ ...s, identity: { ...s.identity, canonicalGameId: null } }), "market_identity"],
    [(s) => ({ ...s, identity: { ...s.identity, outcome: null } }), "market_identity"],
  ];
  for (const [edit, dimension] of edits) {
    const r = compareContracts(A, terms("kalshi", "b", {}, edit));
    assert.equal(r.verdict, "ambiguous", dimension);
    assert.ok(unknownOn(r).includes(dimension), dimension);
    // the same gap on both sides is still a gap
    assert.equal(
      compareContracts(terms("polymarket", "a", {}, edit), terms("kalshi", "b", {}, edit)).verdict,
      "ambiguous",
    );
  }
});

void test("a known difference decides it even when something else is unknown", () => {
  const r = compareContracts(
    A,
    terms("kalshi", "b", { settlementCurrency: "EUR", expiryMs: null }),
  );
  assert.equal(r.verdict, "not_equivalent");
  assert.equal(status(r, "currency"), "differs");
  assert.equal(status(r, "expiry"), "unknown");
});

void test("a different league, game, market kind or line is a market identity difference", () => {
  const league = compareContracts(A, terms("kalshi", "b", { league: "nba" }));
  assert.deepEqual(differing(league), ["market_identity"]);
  const game = compareContracts(
    A,
    terms("kalshi", "b", {}, (s) => ({
      ...s,
      identity: { ...s.identity, canonicalGameId: "synthetic-game-2" },
    })),
  );
  assert.equal(game.verdict, "not_equivalent");
  assert.deepEqual(differing(game), ["market_identity"]);
  const total =
    (threshold: number) =>
    (s: ContractSpec): ContractSpec => ({
      ...s,
      identity: {
        ...s.identity,
        marketKind: "total",
        outcome: { kind: "total", threshold, yes: "over" },
      },
    });
  assert.equal(
    compareContracts(
      terms("polymarket", "a", {}, total(44.5)),
      terms("kalshi", "b", {}, total(44.5)),
    ).verdict,
    "equivalent",
  );
  const line = compareContracts(
    terms("polymarket", "a", {}, total(44.5)),
    terms("kalshi", "b", {}, total(45.5)),
  );
  assert.equal(line.verdict, "not_equivalent");
  assert.deepEqual(differing(line), ["market_identity"]);
  const kind = compareContracts(A, terms("kalshi", "b", {}, total(44.5)));
  assert.ok(differing(kind).includes("market_identity"));
});

void test("the same contract given twice is ambiguous", () => {
  const r = compareContracts(A, terms("polymarket", "a"));
  assert.equal(r.verdict, "ambiguous");
  assert.deepEqual(unknownOn(r), ["market_identity"]);
});

void test("a leg that contradicts the spec's mapped winner is not known", () => {
  assert.equal(legOf(terms("polymarket", "a")), "home");
  assert.equal(legOf(terms("polymarket", "a", {}, awayLeg)), "away");
  assert.equal(legOf(terms("polymarket", "a", { leg: "away" })), null);
  assert.equal(compareContracts(A, terms("kalshi", "b", { leg: "away" })).verdict, "ambiguous");
});

void test("expiryFromSpec reads a published date and nothing else", () => {
  const s = terms("polymarket", "a").spec;
  assert.equal(expiryFromSpec(s), null);
  const withTime = (v: string): ContractSpec => ({
    ...s,
    trading: { ...s.trading, lastTradingTime: known(v, "venue_api") },
  });
  assert.equal(expiryFromSpec(withTime("2027-01-10T23:00:00.000Z")), EXPIRY);
  assert.equal(expiryFromSpec(withTime("at the final whistle")), null);
});

void test("MI-5: contracts that disagree on the home and away team are never equivalent", () => {
  const teams =
    (home: string | null, away: string | null) =>
    (s: ContractSpec): ContractSpec => ({
      ...s,
      identity: { ...s.identity, outcome: null, homeTeamKey: home, awayTeamKey: away },
    });
  // the same game, the leg given by the caller, the teams swapped on one venue
  const swapped = compareContracts(
    terms("polymarket", "a", { leg: "home" }, teams("syn:HOM", "syn:AWY")),
    terms("kalshi", "b", { leg: "home" }, teams("syn:AWY", "syn:HOM")),
  );
  assert.equal(swapped.verdict, "ambiguous");
  assert.deepEqual(unknownOn(swapped), ["market_identity"]);
  assert.match(JSON.stringify(swapped.dimensions), /do not list the same home and away team/);
  // a team that is not known is not a match
  for (const [h, a] of [
    [null, "syn:AWY"],
    ["syn:HOM", null],
    [null, null],
  ] as const) {
    const r = compareContracts(
      terms("polymarket", "a", { leg: "home" }, teams("syn:HOM", "syn:AWY")),
      terms("kalshi", "b", { leg: "home" }, teams(h, a)),
    );
    assert.equal(r.verdict, "ambiguous");
    assert.match(JSON.stringify(r.dimensions), /home or away team is not known/);
  }
  // the same teams, the leg given by the caller: still equivalent
  assert.equal(
    compareContracts(
      terms("polymarket", "a", { leg: "home" }, teams("syn:HOM", "syn:AWY")),
      terms("kalshi", "b", { leg: "home" }, teams("syn:HOM", "syn:AWY")),
    ).verdict,
    "equivalent",
  );
});

void test("MI-6: an expiry no Date can hold is not known, and nothing throws", () => {
  for (const expiryMs of [1e17, 1.7e18, -1e17, Number.NaN, Number.POSITIVE_INFINITY]) {
    const r = compareContracts(
      terms("polymarket", "a", { expiryMs }),
      terms("kalshi", "b", { expiryMs }),
    );
    assert.equal(r.verdict, "ambiguous", String(expiryMs));
    assert.deepEqual(unknownOn(r), ["expiry"]);
    const one = compareContracts(A, terms("kalshi", "b", { expiryMs }));
    assert.equal(one.verdict, "ambiguous", String(expiryMs));
  }
});

void test("MI-7: an expiry tolerance that is not a finite number matches nothing", () => {
  const years = terms("kalshi", "b", { expiryMs: Date.parse("2030-01-01T00:00:00Z") });
  for (const expiryToleranceMs of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    -1,
    "3600000" as unknown as number,
  ]) {
    const r = compareContracts(A, years, { expiryToleranceMs });
    assert.equal(r.verdict, "ambiguous", String(expiryToleranceMs));
    assert.deepEqual(unknownOn(r), ["expiry"]);
    assert.match(JSON.stringify(r.dimensions), /expiry tolerance is not a finite number/);
    // not even two identical expiries are called a match under such a tolerance
    assert.equal(compareContracts(A, B, { expiryToleranceMs }).verdict, "ambiguous");
  }
});

void test("a stored spec without a section, or with an empty payout, is ambiguous and never thrown on", () => {
  const cut = (section: string) => (s: ContractSpec) =>
    Object.fromEntries(Object.entries(s).filter(([k]) => k !== section)) as unknown as ContractSpec;
  const empty = (s: ContractSpec) =>
    ({ ...s, edge: { ...s.edge, tie: known(null, "rules_text") } }) as unknown as ContractSpec;
  for (const edit of [cut("event"), cut("edge"), cut("settlement"), empty]) {
    const x = terms("polymarket", "a", {}, edit);
    const y = terms("kalshi", "b", {}, edit);
    for (const r of [compareContracts(x, y), compareContracts(x, B), compareContracts(A, y)])
      assert.equal(r.verdict, "ambiguous");
  }
});
