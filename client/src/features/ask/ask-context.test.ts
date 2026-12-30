import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASK_INTRO_KEY,
  askContext,
  contextShown,
  introSeen,
  markIntroSeen,
} from "./ask-context.ts";

const game = { away: "Kansas City Chiefs", home: "Las Vegas Raiders" };

test("a market page offers the game in view to the research analyst", () => {
  assert.deepEqual(askContext({ routeKind: "market", game, authenticated: false }), {
    label: "Kansas City Chiefs at Las Vegas Raiders",
    cta: "Analyze this game",
    prompt: "Analyze Kansas City Chiefs at Las Vegas Raiders",
    view: "analyze",
  });
  assert.equal(askContext({ routeKind: "market", game: null, authenticated: true }), null);
  // A game left over from another page is not offered elsewhere.
  assert.equal(askContext({ routeKind: "home", game, authenticated: true }), null);
});

test("a league with no market offers its day's schedule, never an analysis", () => {
  const offered = askContext({
    routeKind: "market",
    game: null,
    league: { label: "NBA", tradable: false },
    authenticated: false,
  });
  assert.deepEqual(offered, {
    label: "NBA schedule",
    cta: "What's on today?",
    prompt: "What NBA games are on today?",
    view: "analyze",
  });
  // A league with markets and no game in view offers nothing.
  assert.equal(
    askContext({
      routeKind: "market",
      game: null,
      league: { label: "NFL", tradable: true },
      authenticated: false,
    }),
    null,
  );
  // The game in view comes first on a league with markets.
  assert.equal(
    askContext({
      routeKind: "market",
      game,
      league: { label: "NFL", tradable: true },
      authenticated: false,
    })?.cta,
    "Analyze this game",
  );
});

test("the home page offers the Featured Matchup: analysis only where there is a market", () => {
  const facts = askContext({
    routeKind: "home",
    game: null,
    featured: {
      matchup: "Miami Heat at Denver Nuggets",
      team: "Denver Nuggets",
      league: "NBA",
      tradable: false,
    },
    authenticated: false,
  });
  assert.deepEqual(facts, {
    label: "Miami Heat at Denver Nuggets",
    cta: "About this game",
    prompt: "Tell me about the Denver Nuggets game (NBA)",
    view: "analyze",
  });
  const market = askContext({
    routeKind: "home",
    game: null,
    featured: {
      matchup: "Kansas City Chiefs at Las Vegas Raiders",
      team: "Las Vegas Raiders",
      league: "NFL",
      tradable: true,
    },
    authenticated: false,
  });
  assert.equal(market?.prompt, "Analyze the Las Vegas Raiders game");
  // Not offered away from the home page, or with no game featured.
  assert.equal(
    askContext({
      routeKind: "discover",
      game: null,
      featured: { matchup: "A at B", team: "B", league: "NBA", tradable: false },
      authenticated: false,
    }),
    null,
  );
  assert.equal(
    askContext({ routeKind: "home", game: null, featured: null, authenticated: true }),
    null,
  );
});

test("the portfolio is offered to the agent only when signed in", () => {
  for (const routeKind of ["profile", "asset"]) {
    const offered = askContext({ routeKind, game: null, authenticated: true });
    assert.ok(offered);
    assert.equal(offered.view, "agent");
    assert.equal(offered.cta, "Review my positions");
  }
  assert.equal(askContext({ routeKind: "profile", game: null, authenticated: false }), null);
});

test("the introduction is shown once per browser", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
  assert.equal(introSeen(storage), false);
  markIntroSeen(storage);
  assert.equal(data.get(ASK_INTRO_KEY), "1");
  assert.equal(introSeen(storage), true);
  // No storage, or storage that throws: never nag.
  assert.equal(introSeen(null), true);
  assert.equal(
    introSeen({
      getItem: () => {
        throw new Error("denied");
      },
    }),
    true,
  );
  markIntroSeen({
    setItem: () => {
      throw new Error("denied");
    },
  });
});

test("the page offer hides after a question and returns for a new page", () => {
  const featured = askContext({
    routeKind: "home",
    game: null,
    featured: {
      matchup: "Los Angeles Lakers at Minnesota Timberwolves",
      team: "Minnesota Timberwolves",
      league: "NBA",
      tradable: false,
    },
    authenticated: true,
  });
  // Before any question: shown.
  assert.equal(contextShown(featured, null), true);
  // A question about an NFL game sent with the NBA offer on screen: hidden.
  assert.equal(contextShown(featured, "Los Angeles Lakers at Minnesota Timberwolves"), false);
  // A question sent with no offer on screen: a page that offers one shows it.
  assert.equal(contextShown(featured, ""), true);
  // Another game's page after the question: offered again.
  const market = askContext({ routeKind: "market", game, authenticated: false });
  assert.equal(contextShown(market, "Los Angeles Lakers at Minnesota Timberwolves"), true);
  assert.equal(contextShown(null, null), false);
});
