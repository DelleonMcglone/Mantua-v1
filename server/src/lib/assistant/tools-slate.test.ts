/**
 * B1 — `compare_game` and the MARKET_INTEL switch. Off: the answer it has
 * always given, with the same single read. On: the same, plus Polymarket's
 * rows, which D-204 lets the model read; here its stores cannot be read, so
 * each row says so and holds no price. Kalshi is neither read nor named.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { afterEach, test } from "node:test";
import type { DB } from "../../db/client.ts";
import { parsedReach } from "../gate2/parsed-code.ts";
import { msg, scripted, text, toolUse } from "../research/agent-fake.ts";

process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] ??= "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { env } = await import("../../env.ts");
const { compareGame } = await import("./tools-slate.ts");
const { toApi } = await import("./registry.ts");
const { converse } = await import("./runtime.ts");
const { evidenceIn } = await import("./faithful-evidence.ts");

const settings = env as { MARKET_INTEL?: string | undefined };
const before = settings.MARKET_INTEL;
afterEach(() => {
  settings.MARKET_INTEL = before;
});

const NOW = Date.parse("2026-11-20T12:00:00Z");
const GAME = "2026_12_NYJ_MIA";

/** A database that answers the consensus read and counts every read begun. */
function database() {
  const seen = { reads: 0 };
  const row = { homeProb: "0.61", asOf: new Date(NOW - 60_000), bookCount: 9 };
  const query = {
    from: () => query,
    where: () => query,
    orderBy: () => query,
    limit: () => Promise.resolve([row]),
  };
  const db = new Proxy(
    {},
    {
      get: (_t, k) => {
        if (k !== "select") throw new Error(`unexpected database use: ${String(k)}`);
        seen.reads += 1;
        return () => query;
      },
    },
  ) as unknown as DB;
  return { db, seen };
}
const ctx = (db: DB) => ({ db, now: NOW, accountId: "paper-a" });
const run = async (value: string | undefined) => {
  settings.MARKET_INTEL = value;
  const { db, seen } = database();
  return { out: (await compareGame.run({ gameId: GAME }, ctx(db))) as object, reads: seen.reads };
};
/** What the tool returned before B1, byte for byte. */
const BEFORE = JSON.stringify({
  gameId: GAME,
  explanation: {
    note: "Task 009 has no stored explanation for this game (stored: week 11, as of ASOF)",
  },
  consensus: {
    homeProb: 0.61,
    asOf: "2026-11-20T11:59:00.000Z",
    bookCount: 9,
    note: "Sportsbook consensus P(home win) for the game, not a contract's payout probability: compare a contract's price with expected_value's payout probability.",
  },
});
const bytes = (o: object) => JSON.stringify(o).replace(/as of [^)]*\)/, "as of ASOF)");

void test("off, by any value that is not an operator level: the same bytes and the same one read", async () => {
  for (const value of [undefined, "", "0", "1", "Operator"]) {
    const { out, reads } = await run(value);
    assert.equal(bytes(out), BEFORE, String(value));
    assert.equal(reads, 1, String(value));
  }
});

void test("the switch is read on every call, and the tool the model is offered never changes", async () => {
  const offered = JSON.stringify(toApi(compareGame));
  assert.equal("venues" in (await run("operator")).out, true);
  assert.equal(JSON.stringify(toApi(compareGame)), offered);
  assert.equal("venues" in (await run(undefined)).out, false);
  assert.deepEqual(toApi(compareGame), {
    name: "compare_game",
    description:
      "Task 009's comparison of Mantua's models with the market for a game (stored explanation, with its date), and the latest market consensus.",
    input_schema: {
      type: "object",
      properties: {
        gameId: {
          type: "string",
          pattern: "^\\d{4}_\\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$",
          description: "Canonical game id, e.g. 2026_12_NYJ_MIA",
        },
      },
      required: ["gameId"],
      additionalProperties: false,
    },
  });
});

void test("on: today's fields unchanged, Polymarket's rows added, no price made up for one that cannot be read, and no Kalshi", async () => {
  for (const value of ["operator", "users"]) {
    const { out, reads } = await run(value);
    assert.equal(reads, 5, "the consensus, then the venue loader's reads for each outcome");
    const { venues, venuesNote, ...rest } = out as { venues: object[]; venuesNote: string };
    assert.equal(bytes(rest), BEFORE);
    assert.ok(venuesNote);
    assert.deepEqual(
      venues,
      ["home", "away"].map((outcome) => ({
        outcome,
        venue: "polymarket",
        equivalence: "no_verdict",
        restriction: "permitted_with_conditions",
        netPrice: "unavailable",
        source: "polymarket-intl",
        freshness: "unavailable",
        reason:
          "venue data could not be loaded; commercial use has conditions for polymarket-intl (registry commercial: permitted_with_conditions)",
        contractId: null,
        bookReceivedAt: null,
        sizeContracts: null,
      })),
    );
    assert.doesNotMatch(JSON.stringify(out), /kalshi/i);
    // The answer check gains no number an invented price could pass on.
    const e = evidenceIn([{ venues, venuesNote }]);
    for (const n of [0.42, 1, 10, 42, 100])
      for (const unit of ["", "$", "%", "¢"] as const)
        assert.equal(e.has(n, 0.5, unit, "positive"), false, `${String(n)}${unit}`);
  }
});

void test("on, through the assistant: a plain answer passes its check; an invented venue price does not, and the operator's table shows the labels", async () => {
  settings.MARKET_INTEL = "operator";
  const ask = async (answers: string[]) => {
    const model = scripted([
      msg([toolUse("compare_game", { gameId: GAME })], "tool_use"),
      ...answers.map((a) => msg([text(a)], "end_turn")),
    ]);
    const a = await converse(
      "How do the venues compare?",
      [],
      { gameIds: [], note: null },
      model,
      [compareGame],
      ctx(database().db),
    );
    return { a, sent: JSON.stringify(model.calls.at(-1)?.messages) };
  };
  const good = await ask([
    "The sportsbook consensus gives the home team 61%. Polymarket's price is unavailable here.",
  ]);
  assert.equal(good.a.mode, "model");
  assert.match(good.sent, /venue data could not be loaded/);
  assert.doesNotMatch(good.sent, /kalshi/i);

  const invented = "Polymarket's net price is 43¢.";
  const bad = await ask([invented, invented]);
  assert.equal(bad.a.mode, "table");
  assert.match(
    bad.a.text,
    /\| outcome \| venue \| equivalence \| restriction \| netPrice \| source \| freshness \| reason \|/,
  );
  assert.match(
    bad.a.text,
    /\| home \| polymarket \| no_verdict \| permitted_with_conditions \| unavailable \|/,
  );
});

void test("every route that can reach the tool asks for the operator key on every endpoint", () => {
  const src = resolve(import.meta.dirname, "..", "..");
  const tool = resolve(import.meta.dirname, "tools-slate.ts");
  const routes = readdirSync(join(src, "routes"))
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
    .map((f) => join(src, "routes", f))
    .filter((f) => parsedReach([f]).has(tool));
  assert.ok(routes.some((f) => f.endsWith("routes/assistant.ts")));
  assert.ok(routes.some((f) => f.endsWith("routes/decisions.ts")));
  for (const f of routes) {
    const calls = [
      ...readFileSync(f, "utf8").matchAll(
        /\.(?:get|post|put|patch|delete|all|use)\(\s*"\/[^"]*",\s*(\w+)/g,
      ),
    ];
    assert.ok(calls.length > 0, relative(src, f));
    for (const c of calls) assert.equal(c[1], "requireOpsAuth", `${relative(src, f)}: ${c[0]}`);
  }
});
