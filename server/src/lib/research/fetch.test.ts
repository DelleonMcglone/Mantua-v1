/**
 * Task 030 — the feed reader: approved URLs only, the Sportradar key in a
 * header and never in a URL, each feed fetched once per run, and a
 * missing key reported as an error rather than a silent empty feed.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { feedReader, httpGet } from "./fetch.ts";
import { fixtureGames, fixtureText, NOW } from "./research-fake.ts";

test("only approved URLs are fetched", async () => {
  await assert.rejects(httpGet("https://example.com/news"), /not an approved research source/);
});

test("each feed is fetched once per run, from the approved host", async () => {
  const urls: string[] = [];
  const get = (url: string) => (urls.push(url), Promise.resolve(fixtureText("espn-injuries.json")));
  const read = feedReader(
    { sportradarKey: null, sportradarAccess: "trial", season: 2026 },
    fixtureGames(),
    NOW,
    get,
  );
  const a = await read("espn_site", "injuries");
  const b = await read("espn_site", "injuries");
  assert.equal(a.length, 20);
  assert.equal(b, a);
  assert.deepEqual(urls, ["https://site.api.espn.com/apis/site/v2/sports/football/nfl/injuries"]);
});

test("the Sportradar key goes in a header; without one the feed errors", async () => {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const get = (url: string, headers: Record<string, string> = {}) => (
    seen.push({ url, headers }),
    Promise.resolve(fixtureText("sportradar-transactions.json"))
  );
  const read = feedReader(
    { sportradarKey: "k-test", sportradarAccess: "trial", season: 2026 },
    [],
    NOW,
    get,
  );
  const tx = await read("sportradar_nfl", "daily_transactions");
  assert.equal(tx.length, 1);
  assert.equal(
    seen[0]?.url,
    "https://api.sportradar.com/nfl/official/trial/v7/en/league/2026/11/23/transactions.json",
  );
  assert.equal(seen[0]?.headers["x-api-key"], "k-test");
  assert.ok(!seen[0]?.url.includes("k-test"));
  const none = feedReader(
    { sportradarKey: null, sportradarAccess: "trial", season: 2026 },
    [],
    NOW,
    get,
  );
  await assert.rejects(
    none("sportradar_nfl", "daily_transactions"),
    /SPORTRADAR_API_KEY is not set/,
  );
});
