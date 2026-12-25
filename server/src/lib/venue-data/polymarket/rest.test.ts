import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HttpDeps } from "../http.ts";
import { polymarketRest } from "./rest.ts";
import { POLYMARKET_CAPABILITIES } from "../venue-limits.ts";

type Json = Record<string, unknown>;
const fx = (name: string): Json =>
  JSON.parse(
    readFileSync(new URL(`../fixtures/polymarket/${name}`, import.meta.url), "utf8"),
  ) as Json;
const KICK = Date.parse("2026-11-22T18:00:00Z");
const NOW = KICK - 3_600_000;

function fakeHttp(route: (url: string, body: unknown) => unknown): HttpDeps & { urls: string[] } {
  const urls: string[] = [];
  return {
    urls,
    userAgent: "Mantua/test",
    sleep: () => Promise.resolve(),
    fetch: (url, init) => {
      urls.push(url);
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      return Promise.resolve(new Response(JSON.stringify(route(url, body)), { status: 200 }));
    },
  };
}

void describe("polymarketRest.discover (Task 012)", () => {
  const game = fx("gamma-event.json");
  const futures = { slug: "nfl-super-bowl-2027-winner", title: "Super Bowl", markets: [] };
  const props = { ...game, slug: "nfl-mia-buf-2026-11-22-player-props" };
  void it("reads open NFL events, keeps game events in the window, drops the rest", async () => {
    const http = fakeHttp((url) => (url.includes("offset=0") ? [game, futures, props] : []));
    const contracts = await polymarketRest(http, () => NOW).discover({ from: NOW, to: KICK + 1 });
    assert.equal(contracts.length, 6);
    assert.match(
      http.urls[0] ?? "",
      /gamma-api\.polymarket\.com\/events\?tag_slug=nfl&closed=false&limit=100&offset=0/,
    );
  });
  void it("a game outside the window is not returned", async () => {
    const http = fakeHttp(() => [game]);
    assert.equal(
      (await polymarketRest(http, () => NOW).discover({ from: KICK + 1, to: KICK + 2 })).length,
      0,
    );
  });
});

void describe("polymarketRest.snapshot (Task 012)", () => {
  void it("POSTs /books in batches of the declared size and parses each book", async () => {
    const book = fx("clob-book.json");
    const http = fakeHttp((_url, body) =>
      (body as { token_id: string }[]).map((b) => ({ ...book, asset_id: b.token_id })),
    );
    const ids = Array.from(
      { length: POLYMARKET_CAPABILITIES.maxBatch + 1 },
      (_, i) => `t${String(i)}`,
    );
    const snaps = await polymarketRest(http, () => NOW).snapshot(ids);
    assert.equal(snaps.length, ids.length);
    assert.equal(http.urls.length, 2);
    assert.equal(http.urls[0], "https://clob.polymarket.com/books");
    assert.equal(snaps[0]?.receivedAt, NOW);
  });
  void it("a book that fails to parse is left out, never half-kept", async () => {
    const http = fakeHttp(() => [{ asset_id: "x", market: "m", bids: [], asks: [] }]);
    assert.deepEqual(await polymarketRest(http, () => NOW).snapshot(["x"]), []);
  });
});
