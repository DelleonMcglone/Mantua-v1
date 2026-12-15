import { test } from "node:test";
import assert from "node:assert/strict";
import { ASK_INTRO_KEY, askContext, introSeen, markIntroSeen } from "./ask-context.ts";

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
