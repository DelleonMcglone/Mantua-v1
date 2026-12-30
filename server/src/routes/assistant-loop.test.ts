/**
 * B4 — the ops assistant's route with the agent switch off and on. Real
 * router, guard and provider library; the provider itself is a stub in
 * this process, and any other address is refused.
 *
 *  - Off, no code of the new loop is loaded: the engine's own list of
 *    loaded scripts is read. That file comes first, before it is ever on.
 *  - On a database (VENUE_TEST_DATABASE_URL): the same scripted
 *    conversation on both loops, compared as stored; one usage record per
 *    model call on the new loop and none on the existing one; the switch
 *    turned off again; the notice when records cannot be written.
 */
import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import inspector from "node:inspector";
import type { Server } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import express from "express";
import type { PoolClient } from "pg";

const url = process.env["VENUE_TEST_DATABASE_URL"];
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@127.0.0.1:1/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";
const KEY = "ops-key-for-assistant-tests-0123456789abcdef";
process.env["MANTUA_OPS_KEY"] = KEY;
process.env["ANTHROPIC_API_KEY"] = "test-key-never-sent-anywhere";
delete process.env["AGENT_INFRA"];
delete process.env["INFERENCE_GATE"];

// ── The provider, in this process ───────────────────────────────────────
let steps: Anthropic.Message[] = [];
let sent: Anthropic.MessageCreateParamsNonStreaming[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const to = new URL(input instanceof Request ? input.url : String(input));
  if (to.hostname === "127.0.0.1") return realFetch(input, init);
  if (to.hostname !== "api.anthropic.com") return Promise.reject(new Error("no network in tests"));
  sent.push(JSON.parse(init?.body as string) as Anthropic.MessageCreateParamsNonStreaming);
  const step = steps.shift();
  return Promise.resolve(
    step
      ? new Response(JSON.stringify(step), { headers: { "content-type": "application/json" } })
      : new Response("{}", { status: 400 }),
  );
};

const { msg, text, toolUse } = await import("../lib/research/agent-fake.ts");
const { assistantRouter } = await import("./assistant.ts");
const { env } = await import("../env.ts");
const { db } = await import("../db/client.ts");
const schema = await import("../db/schema/index.ts");
const { operatorView } = await import("../lib/events/view-read.ts");

const set = (value: "operator" | undefined) => {
  (env as { AGENT_INFRA?: string | undefined }).AGENT_INFRA = value;
};
let server: Server;
let base = "";
before(async () => {
  const app = express();
  app.use(express.json(), assistantRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      resolve();
    });
  });
  const a = server.address();
  base = `http://127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`;
});
after(async () => {
  server.close();
  globalThis.fetch = realFetch;
  await db.$client.end();
});
const post = async (body: object, key = KEY) => {
  const res = await fetch(`${base}/api/ops/assistant`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
/** Every script of the new loop that this process has loaded. */
function loadedNewLoop(): string[] {
  const s = new inspector.Session();
  s.connect();
  const urls: string[] = [];
  s.on("Debugger.scriptParsed", (m) => urls.push(m.params.url));
  s.post("Debugger.enable");
  s.disconnect();
  assert.ok(
    urls.some((u) => u.includes("/lib/assistant/runtime.ts")),
    "the list holds what is loaded",
  );
  return urls.filter((u) =>
    /\/lib\/agent-infra\/|\/lib\/assistant\/(new-loop|operator-turn|model-provider)/.test(u),
  );
}

void describe("the agent switch on the ops assistant's route", () => {
  void it("off: a request loads nothing of the new loop; on: it does, for an operator only", async () => {
    set(undefined);
    steps = [];
    await post({ message: "Which games are there?" });
    assert.deepEqual(loadedNewLoop(), []);
    set("operator");
    assert.equal((await post({ message: "hi" }, `${KEY}x`)).status, 401);
    assert.deepEqual(loadedNewLoop(), [], "an unauthorized request reaches none of it");
    await post({ message: "hi" });
    assert.ok(loadedNewLoop().some((u) => u.includes("operator-turn")));
    set(undefined);
  });
});

const usage = {
  input_tokens: 1_000,
  output_tokens: 100,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_creation: null,
};
const billed = (m: Anthropic.Message) => ({ ...m, usage }) as unknown as Anthropic.Message;
const GAME = "2026_12_NYJ_MIA";
/** Two turns: a tool and an answer; a rewrite that ends in the table. */
const script = () => [
  [
    billed(msg([toolUse("risk_status", {}, "t1")], "tool_use")),
    billed(msg([text("No paper figures to show.")], "end_turn")),
  ],
  [
    billed(msg([toolUse("compare_game", { gameId: GAME }, "t1")], "tool_use")),
    billed(msg([text("It is 71.3% likely.")], "end_turn")),
    billed(msg([text("It is 71.3% likely.")], "end_turn")),
  ],
];

void describe(
  "the route on stored data",
  { skip: !url && "VENUE_TEST_DATABASE_URL not set" },
  () => {
    let lock: PoolClient | null = null;
    before(async () => {
      lock = await db.$client.connect();
      await lock.query("select pg_advisory_lock(12012)");
    });
    after(async () => {
      await lock?.query("select pg_advisory_unlock(12012)");
      lock?.release();
    });
    const converse = async () => {
      let id: unknown = null;
      const replies: Record<string, unknown>[] = [];
      const modes: unknown[] = [];
      for (const [i, s] of script().entries()) {
        steps = s;
        sent = [];
        const r = await post({
          conversationId: id,
          message: i === 0 ? "How is my paper risk?" : `Compare ${GAME}`,
        });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        id = r.body["conversationId"];
        replies.push(r.body);
        modes.push(r.body["mode"]);
      }
      const rows = await db
        .select()
        .from(schema.assistantTurns)
        .where(eq(schema.assistantTurns.conversationId, String(id)));
      return {
        id,
        modes,
        replies: replies.map((r): Record<string, unknown> => ({ ...r, conversationId: "" })),
        rows: rows.map((r) => ({ ...r, id: 0, at: 0, recordedAt: 0, conversationId: "" })),
      };
    };
    const records = async () => (await db.select().from(schema.modelUsage)).length;

    void it("both loops store the same conversation; only the new one records usage; off again is as before", async () => {
      const start = await records();
      set(undefined);
      const old = await converse();
      assert.equal(await records(), start, "the existing loop records nothing");
      set("operator");
      const now = await converse();
      assert.equal(await records(), start + 5, "one record per model call");
      const rows = await db.select().from(schema.modelUsage);
      const mine = rows.slice(-5);
      assert.deepEqual([...new Set(mine.map((r) => r.surface))], ["ops_assistant"]);
      assert.equal(new Set(mine.map((r) => r.requestId)).size, 2, "one request id per question");
      assert.ok(mine.every((r) => r.costUsd !== null));
      assert.deepEqual(old.modes, ["model", "table"]);
      assert.equal(sent.length, 3, "the last question took three calls, all to the stub");
      // The new loop's own: its prompt, what the model was not given, and those results shown.
      const reply = (r: Record<string, unknown>) => {
        const { withheld: _w, ...checks } = r["checks"] as Record<string, unknown>;
        return { ...r, data: undefined, promptVersion: "", checks };
      };
      assert.deepEqual(now.replies.map(reply), old.replies.map(reply));
      assert.match(String(now.replies[0]?.["data"]), /\*\*risk_status\*\* \(R1\)/);
      assert.equal(now.replies[1]?.["data"], undefined, "a table answer holds them already");
      assert.ok(old.replies.every((r) => r["data"] === undefined));
      const plain = (rows: typeof now.rows) =>
        rows.map(({ promptVersion, checks, ...r }) => {
          const { withheld, ...c } = checks as Record<string, unknown>;
          return { version: promptVersion, withheld, rest: { ...r, checks: c } };
        });
      const [nowRows, oldRows] = [plain(now.rows), plain(old.rows)];
      assert.deepEqual(
        nowRows.map((r) => r.rest),
        oldRows.map((r) => r.rest),
      );
      assert.ok(nowRows.every((r) => r.version === "assistant/5" && Array.isArray(r.withheld)));
      assert.ok(oldRows.every((r) => r.version === "assistant/3" && r.withheld === undefined));
      const id = String(now.id);
      const page = (await (
        await fetch(`${base}/api/ops/assistant/${id}`, {
          headers: { authorization: `Bearer ${KEY}` },
        })
      ).json()) as { turns: { data?: string }[] };
      // The database keeps an object's fields in its own order.
      const lines = (t: unknown) =>
        String(t)
          .split(/[|\n]/)
          .map((x) => x.trim())
          .sort();
      assert.deepEqual(
        lines(page.turns[0]?.data),
        lines(now.replies[0]?.["data"]),
        "shown again when it is reopened",
      );
      const { alerts } = await operatorView(db, Date.now() - 60_000);
      const told = alerts.filter((x) => x.link === "/ops/events?about=assistant-turn");
      assert.ok(told.filter((x) => x.happened[0]?.includes(id)).length === 2, "a line a turn");
      set(undefined);
      const again = await converse();
      assert.deepEqual({ ...again, id: "" }, { ...old, id: "" });
      assert.equal(await records(), start + 5);
    });

    void it("the client is given the turn's abort signal, and nothing more when the switch is off", async () => {
      const create = mock.method(Anthropic.Messages.prototype, "create");
      try {
        for (const value of [undefined, "operator"] as const) {
          set(value);
          steps = [billed(msg([text("Which game do you mean?")], "end_turn"))];
          assert.equal((await post({ message: "and that one?" })).status, 200);
          const options = create.mock.calls.at(-1)?.arguments[1] as
            | { signal?: unknown }
            | undefined;
          if (value === undefined) assert.equal(options, undefined);
          else assert.ok(options?.signal instanceof AbortSignal);
        }
      } finally {
        set(undefined);
        create.mock.restore();
      }
    });

    void it("a turn that cannot be stored: the error still says what was done", async () => {
      const insert = db.insert.bind(db);
      const failing = (table: unknown) => {
        if (table === schema.assistantTurns) throw new Error("no space left");
        return insert(table as typeof schema.modelUsage);
      };
      Object.assign(db, { insert: failing });
      set("operator");
      try {
        // A step of a decision that does not exist writes nothing.
        const decisionId = "D-00000000-0000-4000-8000-000000000000";
        steps = [
          billed(msg([toolUse("decision_step", { decisionId, kind: "call" }, "t1")], "tool_use")),
          billed(msg([text("Which game do you mean?")], "end_turn")),
        ];
        const r = await post({ message: "Run it" });
        assert.equal(r.status, 503);
        assert.match(
          String(r.body["error"]),
          /no space left Actions in this request: decision step "call" \(R1\): reported an error/,
        );
      } finally {
        set(undefined);
        Object.assign(db, { insert });
      }
    });

    void it("records that cannot be written: the answer is given, and the operator is told in the reply", async () => {
      // The rest of the database works: only the record's own insert fails.
      const insert = db.insert.bind(db);
      const failing = (table: unknown) => {
        if (table !== schema.modelUsage) return insert(table as typeof schema.assistantTurns);
        return {
          values: () => ({ onConflictDoNothing: () => Promise.reject(new Error("no space left")) }),
        };
      };
      Object.assign(db, { insert: failing });
      set("operator");
      try {
        steps = [billed(msg([text("Which game do you mean?")], "end_turn"))];
        const r = await post({ message: "and that one?" });
        assert.equal(r.status, 200);
        assert.equal(r.body["text"], "Which game do you mean?");
        assert.match(String(r.body["notice"]), /may not have been recorded/);
        // With no reply left the provider refuses the request: the error says both.
        const failed = await post({ message: "and that one?" });
        assert.equal(failed.status, 503);
        assert.match(String(failed.body["error"]), /could not process.*may not have been recorded/);
      } finally {
        set(undefined);
        Object.assign(db, { insert });
      }
    });
  },
);
