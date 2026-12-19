import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import {
  AGE_HEADER,
  backupKeys,
  checkBackup,
  isAgeRecipient,
  MIN_BACKUP_BYTES,
  refuseBackupUrl,
} from "./backup-plan.ts";

const WORKFLOW = readFileSync(
  resolve(import.meta.dirname, "../../../../.github/workflows/db-backup.yml"),
  "utf8",
);

void test("every day gets a daily copy; Sundays a weekly; the 1st a monthly", () => {
  assert.deepEqual(backupKeys(new Date("2026-12-22T08:00:00Z")), [
    "daily/mantua-2026-12-22.dump.age",
  ]);
  assert.deepEqual(backupKeys(new Date("2026-12-20T08:00:00Z")), [
    "daily/mantua-2026-12-20.dump.age",
    "weekly/mantua-2026-12-20.dump.age",
  ]);
  assert.deepEqual(backupKeys(new Date("2027-01-01T08:00:00Z")), [
    "daily/mantua-2027-01-01.dump.age",
    "monthly/mantua-2027-01-01.dump.age",
  ]);
  // A Sunday that is also the 1st gets all three.
  assert.equal(backupKeys(new Date("2026-11-01T08:00:00Z")).length, 3);
  assert.throws(() => backupKeys(new Date("nope")));
});

void test("only an age public key is accepted as the recipient", () => {
  assert.equal(isAgeRecipient(`age1${"q".repeat(58)}`), true);
  assert.equal(isAgeRecipient(`AGE-SECRET-KEY-1${"Q".repeat(58)}`), false);
  assert.equal(isAgeRecipient("age1short"), false);
  assert.equal(isAgeRecipient(""), false);
});

void test("an unencrypted or truncated dump is rejected", () => {
  assert.equal(checkBackup({ bytes: MIN_BACKUP_BYTES, head: `${AGE_HEADER}\n-> X25519` }).ok, true);
  const plain = checkBackup({ bytes: MIN_BACKUP_BYTES, head: "PGDMP" });
  assert.equal(plain.ok, false);
  assert.match(plain.problems.join(" "), /not encrypted/);
  const small = checkBackup({ bytes: 1024, head: AGE_HEADER });
  assert.equal(small.ok, false);
  assert.match(small.problems.join(" "), /incomplete/);
});

void test("the pooled host and the owner role are refused", () => {
  const direct = "postgresql://backup_reader:x@ep-example-123.c-3.us-east-1.aws.neon.tech/neondb";
  assert.equal(refuseBackupUrl(direct), null);
  assert.match(
    refuseBackupUrl(direct.replace("ep-example-123.", "ep-example-123-pooler.")) ?? "",
    /pooled/,
  );
  assert.match(refuseBackupUrl(direct.replace("backup_reader", "neondb_owner")) ?? "", /owner/);
  assert.match(refuseBackupUrl("https://example.com") ?? "", /Postgres/);
  assert.match(refuseBackupUrl("nonsense") ?? "", /connection string/);
});

void test("the workflow never writes the plain dump to disk and never holds a private key", () => {
  // pg_dump is piped straight into age.
  assert.match(WORKFLOW, /pg_dump[^\n]*\\\n\s*\| age /);
  assert.ok(!/pg_dump[^|]*(--file|-f )/.test(WORKFLOW), "pg_dump writes a plain file");
  assert.ok(
    !/AGE-SECRET-KEY|age -d|--decrypt|--identity/.test(WORKFLOW),
    "the workflow can decrypt",
  );
  // Only the application's own secret names appear; the owner database URL is not used.
  assert.ok(!/secrets\.DATABASE_URL\b/.test(WORKFLOW), "the workflow uses the owner connection");
  // It is off unless the owner's switch is set.
  assert.match(WORKFLOW, /vars\.DB_BACKUP/);
  // It cannot delete or list in the bucket.
  assert.ok(!/s3 (rm|rb|sync|ls)|delete-object/.test(WORKFLOW), "the workflow deletes or lists");
});
