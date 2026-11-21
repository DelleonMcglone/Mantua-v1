import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { HttpDeps } from "../http.ts";
import { clarificationsReader } from "./clarifications.ts";

void describe("clarificationsReader (Task 013, documented Gamma endpoint shape)", () => {
  void it("reads content and txTimestamp, oldest first, and caches per market", async () => {
    const urls: string[] = [];
    let now = 0;
    const http: HttpDeps = {
      userAgent: "Mantua/test",
      sleep: () => Promise.resolve(),
      fetch: (url) => {
        urls.push(url);
        const body = [
          {
            id: 2,
            marketId: 9,
            content: "Second.",
            clearBook: false,
            txTimestamp: "2026-11-21T20:00:00Z",
          },
          {
            id: 1,
            marketId: 9,
            content: "First.",
            clearBook: true,
            txTimestamp: "2026-11-21T19:00:00Z",
          },
          { id: 3, marketId: 9, content: "", txTimestamp: "2026-11-21T21:00:00Z" },
        ];
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
      },
    };
    const read = clarificationsReader(http, () => now, 1000);
    assert.deepEqual(
      (await read("9")).map((c) => c.content),
      ["First.", "Second."],
    );
    await read("9");
    now = 1001;
    await read("9");
    assert.deepEqual(urls, [
      "https://gamma-api.polymarket.com/market-clarifications?market_id=9",
      "https://gamma-api.polymarket.com/market-clarifications?market_id=9",
    ]);
  });
});
