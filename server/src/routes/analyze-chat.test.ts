import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, describe, it } from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { createAnalyzeChatRouter } = await import("./analyze-chat.ts");
const { UNFINISHED_LOOKUP } = await import("../lib/research-chat.ts");
const { SIGN_IN_MESSAGE } = await import("../lib/guest-access/allowance.ts");
type Deps = import("./analyze-chat.ts").AnalyzeChatDeps;
type Event = import("../lib/agent-chat.ts").AgentChatEvent;

/** The home chat route: what a signed-out visitor's question costs them. */
const servers: Server[] = [];
after(() => {
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
});

const text = (delta: string): Event => ({ type: "text", delta });
const DONE: Event = { type: "done" };

async function serve(over: Partial<Deps> & { user?: string } = {}) {
  const { user, ...deps } = over;
  const settled: string[] = [];
  const holds: { guestKey: string; networkKey: string }[] = [];
  const asked: { history?: unknown[] }[] = [];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (user) req.privyUserId = user;
    next();
  });
  app.use(
    createAnalyzeChatRouter({
      configured: () => true,
      hold: (who) => {
        holds.push(who);
        return Promise.resolve({ id: `h${String(holds.length)}` });
      },
      settle: (_id, outcome) => {
        settled.push(outcome);
        return Promise.resolve();
      },
      remaining: () => Promise.resolve(3 - settled.filter((o) => o === "answered").length),
      run: async function* (params) {
        await Promise.resolve();
        asked.push(params);
        yield text("The Bears.");
        yield DONE;
      },
      ...deps,
    }),
  );
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => {
      resolve(s);
    });
  });
  servers.push(server);
  const address = server.address();
  const origin = `http://127.0.0.1:${String(typeof address === "object" ? address?.port : 0)}`;
  const post = (
    body: unknown = { message: "who wins" },
    init: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  ) =>
    fetch(`${origin}/api/analyze/chat`, {
      method: "POST",
      ...init,
      headers: { "Content-Type": "application/json", ...init.headers },
      body: JSON.stringify(body),
    });
  return { origin, post, settled, holds, asked };
}

const frames = async (res: Response): Promise<{ type: string; remaining?: number }[]> =>
  (await res.text())
    .split("\n\n")
    .filter(Boolean)
    .map((f) => JSON.parse(f.slice("data: ".length)) as { type: string; remaining?: number });

void describe("home chat for a signed-out visitor", () => {
  void it("uses up a question that was answered and says what is left, before done", async () => {
    const s = await serve();
    const events = await frames(await s.post());
    assert.deepEqual(s.settled, ["answered"]);
    assert.deepEqual(events.slice(-2), [{ type: "guest_allowance", remaining: 2 }, DONE]);
  });

  void it("asks for a sign-in when the questions are used up, without calling the model", async () => {
    const s = await serve({ hold: () => Promise.resolve({ refused: "used_up" }) });
    const res = await s.post();
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: SIGN_IN_MESSAGE, code: "LOGIN_REQUIRED" });
    assert.equal(s.asked.length, 0);
  });

  void it("refuses when the count cannot be read, rather than answering uncounted", async () => {
    const s = await serve({ hold: () => Promise.reject(new Error("db down")) });
    const res = await s.post();
    assert.equal(res.status, 401);
    assert.equal(s.asked.length, 0);
  });

  void it("takes no hold for an invalid request or an unconfigured analyst", async () => {
    const s = await serve();
    assert.equal((await s.post({ message: "" })).status, 400);
    const off = await serve({ configured: () => false });
    assert.equal((await off.post()).status, 503);
    assert.equal(s.holds.length + off.holds.length, 0);
  });

  void it("settles a turn with no answer as spend, and still leaves the visitor three", async () => {
    for (const last of [[text(UNFINISHED_LOOKUP)], []]) {
      const s = await serve({
        run: async function* () {
          await Promise.resolve();
          yield* last;
          yield DONE;
        },
      });
      const events = await frames(await s.post());
      assert.deepEqual(s.settled, ["abandoned"]);
      assert.ok(events.some((e) => e.type === "guest_allowance" && e.remaining === 3));
    }
  });

  void it("gives the question back after a fault or an error event", async () => {
    const runs: Deps["run"][] = [
      // eslint-disable-next-line require-yield -- fails before it can
      async function* () {
        await Promise.resolve();
        throw new Error("provider down");
      },
      async function* () {
        await Promise.resolve();
        yield text("Half an ans");
        throw new Error("provider down");
      },
      async function* () {
        await Promise.resolve();
        yield { type: "error", message: "no" };
      },
    ];
    for (const run of runs) {
      const s = await serve({ run });
      const events = await frames(await s.post());
      assert.deepEqual(s.settled, ["failed"]);
      assert.ok(events.some((e) => e.type === "guest_allowance" && e.remaining === 3));
    }
  });

  void it("counts an answer the visitor left partway through, and not one never begun", async () => {
    for (const [first, outcome] of [
      [text("The Bears "), "answered"],
      [{ type: "tool_start", id: "1", tool: "get_sports_slate", args: {} }, "abandoned"],
    ] as const) {
      let left: () => void = () => undefined;
      const gone = new Promise<void>((resolve) => {
        left = resolve;
      });
      let settledAs: (o: string) => void = () => undefined;
      const settled = new Promise<string>((resolve) => {
        settledAs = resolve;
      });
      const s = await serve({
        run: async function* () {
          yield first;
          await gone;
          await new Promise((r) => setTimeout(r, 50));
          yield text("win.");
          yield DONE;
        },
        settle: (_id, o) => {
          settledAs(o);
          return Promise.resolve();
        },
      });
      const ac = new AbortController();
      const res = await s.post(undefined, { signal: ac.signal });
      await res.body?.getReader().read();
      ac.abort();
      left();
      assert.equal(await settled, outcome);
    }
  });

  void it("retries a settlement that failed once", async () => {
    let tries = 0;
    const s = await serve({
      settle: () => {
        tries += 1;
        return tries === 1 ? Promise.reject(new Error("blip")) : Promise.resolve();
      },
    });
    await frames(await s.post());
    assert.equal(tries, 2);
  });

  void it("carries at most six prior turns for a visitor, all twenty for an account", async () => {
    const history = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      text: String(i),
    }));
    const guest = await serve();
    await frames(await guest.post({ message: "q", history }));
    assert.deepEqual(guest.asked[0]?.history, history.slice(-6));
    const account = await serve({ user: "did:privy:1" });
    await frames(await account.post({ message: "q", history }));
    assert.equal(account.asked[0]?.history?.length, 20);
  });

  void it("does not meter an account", async () => {
    const s = await serve({ user: "did:privy:1" });
    const events = await frames(await s.post());
    assert.deepEqual([s.holds.length, s.settled.length], [0, 0]);
    assert.ok(events.every((e) => e.type !== "guest_allowance"));
  });
});

void describe("the guest cookie", () => {
  void it("is given once, httpOnly, and names one browser whatever its network", async () => {
    const s = await serve();
    const first = await fetch(`${s.origin}/api/analyze/allowance`);
    assert.deepEqual(await first.json(), { limit: 3, remaining: 3 });
    assert.equal(first.headers.get("cache-control"), "private, no-store");
    const set = first.headers.get("set-cookie") ?? "";
    assert.match(set, /^mantua_guest=[\w-]{43};.*Path=\/api;.*HttpOnly; SameSite=Lax$/);
    const cookie = set.split(";")[0];
    const again = await fetch(`${s.origin}/api/analyze/allowance`, { headers: { cookie } });
    assert.equal(again.headers.get("set-cookie"), null);

    await frames(await s.post(undefined, { headers: { cookie } }));
    await frames(await s.post(undefined, { headers: { cookie } }));
    assert.equal(s.holds[0]?.guestKey, s.holds[1]?.guestKey);
    assert.doesNotMatch(s.holds[0]?.guestKey ?? "net:", /^net:/);
    assert.ok(!cookie.includes(s.holds[0]?.guestKey ?? cookie), "the stored key is a hash");
  });

  void it("counts requests without a usable cookie against their network", async () => {
    const s = await serve();
    const res = await s.post();
    assert.match(res.headers.get("set-cookie") ?? "", /^mantua_guest=[\w-]{43};/);
    await frames(res);
    await frames(await s.post(undefined, { headers: { cookie: "mantua_guest=forged" } }));
    assert.match(s.holds[0]?.guestKey ?? "", /^net:[0-9a-f]{64}$/);
    assert.equal(s.holds[1]?.guestKey, s.holds[0]?.guestKey);
  });
});
