import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TheOddsApi } from "./the-odds-api.ts";
import { OddsProviderError } from "./provider.ts";

const body = readFileSync(new URL("./fixtures/odds-api-historical.json", import.meta.url), "utf8");
const live = JSON.stringify((JSON.parse(body) as { data: unknown }).data);

function fakeFetch(
  responses: Array<{ status: number; body?: string; headers?: Record<string, string> }>,
) {
  const calls: string[] = [];
  const fetchImpl = ((input: string | URL | Request) => {
    calls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const r = responses.shift() ?? { status: 500 };
    return Promise.resolve(
      new Response(r.body ?? "", { status: r.status, headers: r.headers ?? {} }),
    );
  }) as typeof fetch;
  return { fetchImpl, calls };
}
const noSleep = async () => {};
const make = (f: typeof fetch) =>
  new TheOddsApi({
    apiKey: "secret-key",
    regions: ["us", "eu"],
    markets: ["h2h", "spreads", "totals"],
    fetchImpl: f,
    sleep: noSleep,
  });

void describe("TheOddsApi (Task 001)", () => {
  void it("historical: builds the request, parses the envelope and reads the credit headers", async () => {
    const { fetchImpl, calls } = fakeFetch([
      { status: 200, body, headers: { "x-requests-remaining": "4990", "x-requests-used": "10" } },
    ]);
    const snap = await make(fetchImpl).historicalSnapshot(new Date("2023-09-06T23:59:00Z"));
    assert.equal(calls.length, 1);
    const u = new URL(calls[0] ?? "");
    assert.equal(u.pathname, "/v4/historical/sports/americanfootball_nfl/odds");
    assert.equal(u.searchParams.get("regions"), "us,eu");
    assert.equal(u.searchParams.get("markets"), "h2h,spreads,totals");
    assert.equal(u.searchParams.get("oddsFormat"), "american");
    assert.equal(u.searchParams.get("date"), "2023-09-06T23:59:00Z");
    assert.equal(u.searchParams.get("apiKey"), "secret-key");
    assert.equal(snap.mode, "historical");
    assert.equal(snap.snapshotAt, Date.parse("2023-09-06T23:55:00Z"));
    assert.equal(snap.requestedAt, Date.parse("2023-09-06T23:59:00Z"));
    assert.equal(snap.events.length, 2);
    assert.equal(snap.rejected, 2);
    assert.equal(snap.creditsRemaining, 4990);
    assert.equal(snap.creditsUsed, 10);
  });
  void it("live: the current board, stamped with the fetch time", async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: live }]);
    const before = Date.now();
    const snap = await make(fetchImpl).currentOdds();
    assert.equal(new URL(calls[0] ?? "").pathname, "/v4/sports/americanfootball_nfl/odds");
    assert.equal(snap.mode, "live");
    assert.ok(snap.snapshotAt >= before);
    assert.equal(snap.events.length, 2);
    assert.equal(snap.creditsRemaining, null);
  });
  void it("retries 429 and 5xx with backoff, then succeeds", async () => {
    const { fetchImpl, calls } = fakeFetch([
      { status: 429 },
      { status: 503 },
      { status: 200, body },
    ]);
    const snap = await make(fetchImpl).historicalSnapshot(new Date("2023-09-06T23:59:00Z"));
    assert.equal(calls.length, 3);
    assert.equal(snap.events.length, 2);
  });
  void it("gives up after the attempt budget", async () => {
    const { fetchImpl, calls } = fakeFetch([
      { status: 429 },
      { status: 429 },
      { status: 429 },
      { status: 429 },
      { status: 429 },
    ]);
    await assert.rejects(make(fetchImpl).historicalSnapshot(new Date()), OddsProviderError);
    assert.equal(calls.length, 5);
  });
  void it("does not retry a 401 and never puts the key in the error", async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 401, body: '{"message":"bad key"}' }]);
    await assert.rejects(make(fetchImpl).historicalSnapshot(new Date()), (e: unknown) => {
      assert.ok(e instanceof OddsProviderError);
      assert.equal(e.status, 401);
      assert.ok(!e.message.includes("secret-key"));
      return true;
    });
    assert.equal(calls.length, 1);
  });
  void it("a 200 that is not a snapshot envelope is an error, not an empty snapshot", async () => {
    const { fetchImpl } = fakeFetch([{ status: 200, body: "[]" }]);
    await assert.rejects(make(fetchImpl).historicalSnapshot(new Date()), OddsProviderError);
  });
});
