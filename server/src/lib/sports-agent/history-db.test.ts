/** A session as it is stored and read back (only when VENUE_TEST_DATABASE_URL is set). */
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { eq } from "drizzle-orm";

const url = process.env["VENUE_TEST_DATABASE_URL"];
process.env["NODE_ENV"] = "test";
process.env["DATABASE_URL"] = url ?? "postgres://stub:stub@localhost:5432/stub";
process.env["PRIVY_APP_ID"] ??= "test-stub";
process.env["PRIVY_APP_SECRET"] ??= "test-stub";

const { db } = await import("../../db/client.ts");
const { users } = await import("../../db/schema/index.ts");
const { ensureSession, persistMessage } = await import("../agent-chat.ts");
const { loadSession } = await import("./history.ts");

void describe("a stored session", { skip: !url && "VENUE_TEST_DATABASE_URL not set" }, () => {
  const privyUserId = `did:privy:history-${String(process.pid)}`;
  after(async () => {
    await db.delete(users).where(eq(users.privyUserId, privyUserId));
    await (db.$client as { end(): Promise<void> }).end();
  });

  void it("reads back in order, with its steps, and no other session's messages", async () => {
    const [user] = await db.insert(users).values({ privyUserId }).returning({ id: users.id });
    const one = await ensureSession(undefined, user.id, "Bears?");
    const two = await ensureSession(undefined, user.id, "other");
    await persistMessage({ sessionId: two, role: "user", content: "not this one" });
    await persistMessage({ sessionId: one, role: "user", content: "Bears?" });
    const step = { tool: "nfl_research", args: { team: "Bears" }, ok: true, data: { a: 1 } };
    await persistMessage({
      sessionId: one,
      role: "assistant",
      content: "They are 10-6.",
      parsedIntent: { loop: "shared", given: ["nflverse"], steps: [step] },
    });
    const s = await loadSession(one);
    assert.deepEqual(s.history, [
      { role: "user", content: "Bears?" },
      { role: "assistant", content: "They are 10-6." },
    ]);
    assert.deepEqual(s.given, ["nflverse"]);
    assert.deepEqual(s.steps, [{ tool: step.tool, args: step.args, data: step.data }]);
  });
});
