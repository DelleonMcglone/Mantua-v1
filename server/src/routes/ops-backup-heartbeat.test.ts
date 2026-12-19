/**
 * D-191 addendum item 7 — the backup's report route and the alert it
 * feeds, end to end over the real routers with the store stubbed.
 */
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgres://stub:stub@localhost:5432/stub";
process.env.PRIVY_APP_ID ??= "test-stub";
process.env.PRIVY_APP_SECRET ??= "test-stub";
process.env.CRON_SECRET = "test-cron-secret";

const { createBackupHeartbeatRouter, backupReportSchema } =
  await import("./ops-backup-heartbeat.ts");
const { buildAlertInput, defaultOpsDeps } = await import("./ops-metrics.ts");
const { evaluateAlerts, DB_BACKUP_STALE_MS } = await import("../lib/alerts.ts");
const { assessPlatformStatus } = await import("../lib/platform-status.ts");

const servers: Server[] = [];
after(() => {
  for (const s of servers) s.close();
});

const NOW = 1_800_000_000_000;
const STORED = {
  ok: true,
  keys: ["daily/mantua-20261222T082013Z-r501a1.dump.age"],
  bytes: 1_234_567_890,
  sha256: "a".repeat(64),
  run: "r501a1",
};

function serve(recorded: { ok: boolean; detail: unknown }[], fail = false): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use(
    createBackupHeartbeatRouter({
      record: (ok, detail) => {
        if (fail) return Promise.reject(new Error("database down"));
        recorded.push({ ok, detail });
        return Promise.resolve();
      },
    }),
  );
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      servers.push(server);
      const address = server.address();
      resolve(
        `http://127.0.0.1:${String(typeof address === "object" && address ? address.port : 0)}`,
      );
    });
  });
}

const post = (base: string, body: unknown, secret = "test-cron-secret") =>
  fetch(`${base}/api/ops/backup-heartbeat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
  });

void describe("POST /api/ops/backup-heartbeat", () => {
  void it("refuses a caller without the cron secret", async () => {
    const recorded: { ok: boolean; detail: unknown }[] = [];
    const base = await serve(recorded);
    assert.equal((await post(base, STORED, "wrong")).status, 401);
    assert.equal(recorded.length, 0);
  });

  void it("records a stored backup as a success and a failed run as a run only", async () => {
    const recorded: { ok: boolean; detail: unknown }[] = [];
    const base = await serve(recorded);
    assert.equal((await post(base, STORED)).status, 200);
    assert.equal((await post(base, { ok: false, run: "r502a1" })).status, 200);
    assert.deepEqual(
      recorded.map((r) => r.ok),
      [true, false],
    );
  });

  void it("refuses a success that names no stored daily object, and names outside the backup's own", async () => {
    const recorded: { ok: boolean; detail: unknown }[] = [];
    const base = await serve(recorded);
    assert.equal((await post(base, { ok: true })).status, 400);
    assert.equal((await post(base, { ...STORED, keys: [] })).status, 400);
    assert.equal(
      (await post(base, { ...STORED, keys: ["weekly/mantua-20261222T082013Z.dump.age"] })).status,
      400,
    );
    assert.equal(
      (await post(base, { ...STORED, keys: ["synthetic/mantua-20261222T082013Z.dump.age"] }))
        .status,
      400,
    );
    assert.equal((await post(base, { ...STORED, keys: ["daily/../x"] })).status, 400);
    assert.equal((await post(base, { ...STORED, bytes: undefined })).status, 400);
    assert.equal(recorded.length, 0);
    assert.equal(backupReportSchema.safeParse(STORED).success, true);
  });

  void it("answers 500 when the report cannot be recorded, so the run fails visibly", async () => {
    const base = await serve([], true);
    assert.equal((await post(base, STORED)).status, 500);
  });
});

void describe("the missed-backup alert from the recorded heartbeat", () => {
  const status = () =>
    Promise.resolve(
      assessPlatformStatus(
        { feeds: [], killSwitch: false, providerBreakers: {}, rpc: { healthy: true } },
        NOW,
      ),
    );
  const alertFor = async (dbBackupLastOk?: () => Promise<Date | null>) => {
    const { dbBackupLastOk: _unused, ...base } = defaultOpsDeps();
    const input = await buildAlertInput({
      ...base,
      readStatus: status,
      readFrozenNotFinal: () => Promise.resolve([]),
      pingDatabase: () => Promise.resolve(),
      haltWatchdogLastOk: () => Promise.resolve(new Date(NOW)),
      now: () => NOW,
      ...(dbBackupLastOk ? { dbBackupLastOk } : {}),
    });
    return evaluateAlerts(input).find((a) => a.id === "db_backup_missed");
  };

  void it("is off by default: with the switch unset nothing is checked", async () => {
    assert.equal("dbBackupLastOk" in defaultOpsDeps(), false);
    assert.equal(await alertFor(), undefined);
  });

  void it("is quiet within 26 hours and pages after", async () => {
    assert.equal(
      await alertFor(() => Promise.resolve(new Date(NOW - DB_BACKUP_STALE_MS))),
      undefined,
    );
    assert.equal(
      (await alertFor(() => Promise.resolve(new Date(NOW - DB_BACKUP_STALE_MS - 1))))?.severity,
      "critical",
    );
  });

  void it("pages when nothing was ever recorded or the record cannot be read", async () => {
    assert.ok(await alertFor(() => Promise.resolve(null)));
    assert.ok(await alertFor(() => Promise.reject(new Error("database down"))));
  });
});
