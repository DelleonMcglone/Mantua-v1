import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  emailOn,
  emailWanted,
  maskEmail,
  notificationEmail,
  sendNotificationEmail,
} from "./email.ts";

const summary = {
  tag: "daily:2026-12-14",
  topic: "summary" as const,
  mode: "live" as const,
  tone: "info" as const,
  title: "Your last 24 hours",
  body: "3 trades filled (2 paper) & <more>.",
  url: "/?open=profile",
};

void describe("notification email", () => {
  void it("is off unless the user turned it on", () => {
    assert.equal(emailOn(null), false);
    assert.equal(emailOn({ trades: true }), false);
    assert.equal(emailOn({ email: "true" }), false);
    assert.equal(emailOn({ email: true }), true);
  });

  void it("covers the daily summary and failures, and nothing else", () => {
    assert.equal(emailWanted({ topic: "summary", tone: "info" }), true);
    assert.equal(emailWanted({ topic: "trades", tone: "error" }), true);
    assert.equal(emailWanted({ topic: "trades", tone: "success" }), false);
    assert.equal(emailWanted({ topic: "approval", tone: "warning" }), false);
  });

  void it("links to the app, escapes the text and says how to turn it off", () => {
    const mail = notificationEmail(summary);
    assert.equal(mail.subject, "Your last 24 hours");
    assert.match(mail.text, /Open Mantua: https:\/\/www\.mantua\.ai\/\?open=profile/);
    assert.match(mail.text, /Turn them off there under Notifications\./);
    assert.match(mail.html, /&amp; &lt;more>/);
    assert.equal(
      notificationEmail({ ...summary, mode: "paper" }).subject.endsWith("(paper)"),
      true,
    );
  });

  void it("hides most of the address it shows back", () => {
    assert.equal(maskEmail("delleon@mantua.ai"), "d••••••@mantua.ai");
    assert.equal(maskEmail("a@b.co"), "a•@b.co");
  });

  void it("sends nothing without a key, and never throws when the provider fails", async () => {
    let calls = 0;
    const fetchOk = ((_url: string, init: RequestInit) => {
      calls += 1;
      const body = JSON.parse(init.body as string) as { to: string[]; subject: string };
      assert.deepEqual(body.to, ["u@example.com"]);
      assert.equal(
        (init.headers as Record<string, string>)["idempotency-key"].startsWith(
          "notif-daily:2026-12-14-",
        ),
        true,
      );
      return Promise.resolve(new Response(JSON.stringify({ id: "m1" }), { status: 200 }));
    }) as unknown as typeof fetch;
    assert.deepEqual(
      await sendNotificationEmail("u@example.com", summary, { apiKey: undefined, fetch: fetchOk }),
      {
        skipped: "no_key",
      },
    );
    assert.equal(calls, 0);
    assert.deepEqual(
      await sendNotificationEmail("u@example.com", summary, { apiKey: "k", fetch: fetchOk }),
      {
        id: "m1",
      },
    );
    const down = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    assert.deepEqual(
      await sendNotificationEmail("u@example.com", summary, { apiKey: "k", fetch: down }),
      {
        error: "offline",
      },
    );
  });
});
