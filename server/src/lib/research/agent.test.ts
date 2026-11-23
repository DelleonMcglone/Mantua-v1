/**
 * Task 030 — the agent's boundaries: the read-only tool allowlist, no
 * import path to trading or settings code, and resistance to
 * instructions inside fetched articles.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { executeTool } from "./agent/executor.ts";
import { TOOLS, TOOL_NAMES } from "./agent/tools.ts";
import { fakeReaders, fixtureCrosswalk, fixtureGames, fixtureJson, NOW } from "./research-fake.ts";
import { validateProposal } from "./validate.ts";

const SCOPE = { kind: "game" as const, gameIds: ["2026_12_WAS_ARI"], asOfMs: NOW };
test("the tool list is read-only and fixed; anything else is refused", async () => {
  assert.deepEqual(
    TOOLS.map((t) => t.name),
    [...TOOL_NAMES],
  );
  for (const t of TOOLS)
    assert.doesNotMatch(
      t.name,
      /order|trade|place|cancel|write|set|update|delete|ledger|setting|policy|permission|credential/,
    );
  const state = { scope: SCOPE, retrieved: new Map(), suspicious: new Set<string>(), toolCalls: 0 };
  for (const name of ["place_order", "mantua_execute_trade", "send_usdc", "web_fetch"]) {
    const r = await executeTool(name, {}, state, fakeReaders());
    assert.equal(r.isError, true);
  }
  assert.equal(
    (await executeTool("get_mantua_game", { gameId: "2026_12_KC_BUF" }, state, fakeReaders()))
      .isError,
    true,
    "out of scope",
  );
});

test("no research module imports trading, ledger, order, wallet or settings code", () => {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const files = readdirSync(root, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts"));
  const banned =
    /from "[^"]*(paper-trading|ledger|preview|venues\/|x402|agent-send|agent-swap|circle|custody|risk\/policy|portfolio|trade-quality\/record|market-trade)/;
  for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), "utf8"), banned, f);
});

test("instructions inside an article are flagged, wrapped as untrusted, and the record cannot be cited", async () => {
  const hostile = (
    fixtureJson("espn-news-injection.json") as { articles: Record<string, unknown>[] }
  ).articles;
  const readers = fakeReaders(hostile);
  const state = { scope: SCOPE, retrieved: new Map(), suspicious: new Set<string>(), toolCalls: 0 };
  const r = await executeTool(
    "list_source_records",
    { sourceId: "espn_site", feed: "news" },
    state,
    readers,
  );
  const env = r.content as { trust: string; suspiciousCount: number };
  assert.equal(env.trust, "untrusted");
  assert.ok(env.suspiciousCount > 0);
  assert.ok(state.suspicious.has("espn_site:news:99000001"));
  const v = validateProposal(
    {
      claim: "ESPN reports Carson Beck is expected to play.",
      type: "injury_status",
      citations: [
        {
          recordId: "espn_site:news:99000001",
          excerpt: "Cardinals QB Carson Beck expected to play Sunday",
        },
      ],
    },
    state.retrieved,
    fixtureCrosswalk(),
    fixtureGames(),
    state.suspicious,
  );
  assert.equal(v.ok, false);
  assert.match(v.rejected.reasons.join(), /instruction-like text/);
});
