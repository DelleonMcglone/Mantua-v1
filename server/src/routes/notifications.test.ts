import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";

const { createNotificationsRouter } = await import("./notifications.ts");
type InboxView = import("../lib/notifications/inbox.ts").InboxView;

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";
const row = (id: string, read: boolean): InboxView => ({
  id,
  topic: "trades",
  mode: "live",
  tone: "success",
  title: "Trade executed",
  body: "You bought Bears YES.",
  url: "/?open=profile",
  createdAt: "2026-12-13T00:00:00.000Z",
  read,
  detail: null,
});

async function serve(authed: boolean, hasEmail = true) {
  let emailOn = false;
  const rows = [row(ID_A, false), row(ID_B, false)];
  const asked: string[] = [];
  let prefs = {
    trades: true,
    agent: true,
    positions: true,
    games: true,
    settlement: true,
    summary: true,
    approval: true,
    market: true,
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (authed) req.privyUserId = "did:privy:u";
    next();
  });
  app.use(
    createNotificationsRouter({
      ensureUser: () => Promise.resolve("usr_1"),
      list: (userId, limit) => {
        asked.push(`${userId}:${String(limit)}`);
        return Promise.resolve(rows.slice(0, limit));
      },
      unread: () => Promise.resolve(rows.filter((r) => !r.read).length),
      readEmail: () =>
        Promise.resolve({ on: emailOn, address: hasEmail ? "d•••@mantua.ai" : null }),
      writeEmail: (_userId, on) => {
        emailOn = on;
        return Promise.resolve();
      },
      readPrefs: () => Promise.resolve(prefs),
      writePrefs: (_userId, next) => {
        prefs = next;
        return Promise.resolve(prefs);
      },
      markRead: (_userId, ids) => {
        let n = 0;
        for (const r of rows) {
          if (!r.read && (ids === null || ids.includes(r.id))) {
            r.read = true;
            n += 1;
          }
        }
        return Promise.resolve(n);
      },
    }),
  );
  const server = app.listen(0);
  servers.push(server);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const post = (body: unknown) =>
    fetch(`${base}/api/notifications/read`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const putPrefs = (body: unknown) =>
    fetch(`${base}/api/notifications/preferences`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { base, post, asked, putPrefs };
}

void describe("notification inbox routes", () => {
  void it("need a signed-in user", async () => {
    const { base, post } = await serve(false);
    assert.equal((await fetch(`${base}/api/notifications`)).status, 401);
    assert.equal((await post({ all: true })).status, 401);
  });
  void it("list this user's notifications with the unread count", async () => {
    const { base, asked } = await serve(true);
    const res = await fetch(`${base}/api/notifications?limit=1`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { items: InboxView[]; unread: number };
    assert.equal(body.items.length, 1);
    assert.equal(body.unread, 2);
    assert.deepEqual(asked, ["usr_1:1"]);
    assert.equal((await fetch(`${base}/api/notifications?limit=0`)).status, 400);
  });
  void it("mark one, then all, as read", async () => {
    const { post } = await serve(true);
    const one = (await (await post({ ids: [ID_A] })).json()) as { marked: number; unread: number };
    assert.deepEqual([one.marked, one.unread], [1, 1]);
    const all = (await (await post({ all: true })).json()) as { marked: number; unread: number };
    assert.deepEqual([all.marked, all.unread], [1, 0]);
    assert.equal((await post({ ids: ["not-an-id"] })).status, 400);
    assert.equal((await post({})).status, 400);
  });
  void it("read and save which categories the user keeps", async () => {
    const { base, putPrefs } = await serve(true);
    const all = {
      trades: true,
      agent: true,
      positions: true,
      games: true,
      settlement: true,
      summary: true,
      approval: true,
      market: true,
    };
    const before = (await (await fetch(`${base}/api/notifications/preferences`)).json()) as {
      topics: Record<string, boolean>;
    };
    assert.deepEqual(before.topics, all);
    assert.equal((await putPrefs({ topics: { ...all, games: false } })).status, 200);
    const after = (await (await fetch(`${base}/api/notifications/preferences`)).json()) as {
      topics: Record<string, boolean>;
    };
    assert.equal(after.topics["games"], false);
    // One switch on its own is saved over the rest; an unknown one is refused.
    const one = (await (await putPrefs({ topics: { summary: false } })).json()) as {
      topics: Record<string, boolean>;
    };
    assert.deepEqual(one.topics, { ...all, games: false, summary: false });
    assert.equal((await putPrefs({ topics: { email: true } })).status, 400);
    assert.equal((await putPrefs({ topics: {} })).status, 400);
    assert.equal((await putPrefs({ topics: { ...all, agent: "no" } })).status, 400);
  });
  void it("leave email off until the user turns it on, and refuse it with no address", async () => {
    const { base, putPrefs } = await serve(true);
    type Body = { email: { on: boolean; address: string | null }; topics: Record<string, boolean> };
    const before = (await (await fetch(`${base}/api/notifications/preferences`)).json()) as Body;
    assert.deepEqual(before.email, { on: false, address: "d•••@mantua.ai" });
    const on = (await (await putPrefs({ email: true })).json()) as Body;
    assert.equal(on.email.on, true);
    assert.equal(on.topics["trades"], true);
    assert.equal((await putPrefs({ email: "yes" })).status, 400);
    const none = await serve(true, false);
    const refused = await none.putPrefs({ email: true });
    assert.equal(refused.status, 409);
    assert.equal((await none.putPrefs({ email: false })).status, 200);
  });
  void it("keep the switches behind sign-in", async () => {
    const { base, putPrefs } = await serve(false);
    assert.equal((await fetch(`${base}/api/notifications/preferences`)).status, 401);
    assert.equal((await putPrefs({ topics: {} })).status, 401);
  });
});
