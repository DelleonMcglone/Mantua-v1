import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import {
  AGE_HEADER,
  backupKeys,
  checkBackup,
  isAgeRecipient,
  MIN_BACKUP_BYTES,
  refuseBackupUrl,
  runLabel,
} from "./backup-plan.ts";

const GITHUB = resolve(import.meta.dirname, "../../../../.github");
const WORKFLOW = readFileSync(join(GITHUB, "workflows/db-backup.yml"), "utf8");
const SYNTHETIC = readFileSync(join(GITHUB, "workflows/db-backup-synthetic.yml"), "utf8");
/** The synthetic workflow without its comment lines. */
const SYNTHETIC_CODE = SYNTHETIC.split("\n")
  .filter((line) => !line.trimStart().startsWith("#"))
  .join("\n");
const UPLOAD_PATH = join(GITHUB, "scripts/db-backup-upload.sh");
const UPLOAD = readFileSync(UPLOAD_PATH, "utf8");

void test("every day gets a daily copy; Sundays a weekly; the 1st a monthly", () => {
  assert.deepEqual(backupKeys(new Date("2026-12-22T08:20:13Z")), [
    "daily/mantua-20261222T082013Z.dump.age",
  ]);
  assert.deepEqual(backupKeys(new Date("2026-12-20T08:20:13Z")), [
    "daily/mantua-20261220T082013Z.dump.age",
    "weekly/mantua-20261220T082013Z.dump.age",
  ]);
  assert.deepEqual(backupKeys(new Date("2027-01-01T08:20:13Z")), [
    "daily/mantua-20270101T082013Z.dump.age",
    "monthly/mantua-20270101T082013Z.dump.age",
  ]);
  // A Sunday that is also the 1st gets all three.
  assert.equal(backupKeys(new Date("2026-11-01T08:00:00Z")).length, 3);
  assert.throws(() => backupKeys(new Date("nope")));
});

void test("two runs on one day never share an object name", () => {
  const at = new Date("2026-12-22T08:20:13Z");
  const first = backupKeys(at, runLabel({ GITHUB_RUN_ID: "501", GITHUB_RUN_ATTEMPT: "1" }));
  const rerun = backupKeys(at, runLabel({ GITHUB_RUN_ID: "501", GITHUB_RUN_ATTEMPT: "2" }));
  const manual = backupKeys(at, runLabel({ GITHUB_RUN_ID: "502", GITHUB_RUN_ATTEMPT: "1" }));
  assert.deepEqual(first, ["daily/mantua-20261222T082013Z-r501a1.dump.age"]);
  assert.equal(new Set([...first, ...rerun, ...manual]).size, 3);
  // A later second is a different name even with no run label.
  assert.notDeepEqual(backupKeys(at), backupKeys(new Date("2026-12-22T08:20:14Z")));
  // The prefixes the lifecycle rules match are unchanged.
  for (const key of backupKeys(new Date("2026-11-01T08:00:00Z"), "r1a1"))
    assert.match(key, /^(daily|weekly|monthly)\/mantua-\d{8}T\d{6}Z-r1a1\.dump\.age$/);
  assert.equal(runLabel({}), undefined);
  assert.equal(runLabel({ GITHUB_RUN_ID: "not a number" }), undefined);
  assert.equal(runLabel({ GITHUB_RUN_ID: "7" }), "r7a1");
  // A label cannot carry a path or a second prefix into the name.
  assert.throws(() => backupKeys(at, "../monthly/x"));
  assert.throws(() => backupKeys(at, ""));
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
  // It never deletes or lists in the bucket.
  assert.ok(!/s3 (rm|rb|sync|ls)|delete-object/.test(WORKFLOW), "the workflow deletes or lists");
});

void test("nothing claims a write-only credential, and the upload goes through the one script", () => {
  assert.ok(
    !/can only write|write-only/i.test(WORKFLOW + UPLOAD),
    "a write-only credential is claimed",
  );
  assert.match(WORKFLOW, /db-backup-upload\.sh backup\.dump\.age keys\.txt/);
  assert.ok(!/aws s3 cp/.test(WORKFLOW), "the workflow uploads outside the script");
  assert.ok(
    !/s3 (rm|rb|sync|ls)|delete-object|list-objects/.test(UPLOAD),
    "the script deletes or lists",
  );
});

/** A stand-in `aws` that keeps objects as files, so the real script runs here. */
function standInBucket(): { dir: string; env: NodeJS.ProcessEnv } {
  const dir = mkdtempSync(join(tmpdir(), "backup-upload-"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "bucket"));
  writeFileSync(
    join(dir, "bin", "aws"),
    `#!/usr/bin/env bash
store="${dir}/bucket"
if [ "$1 $2" = "s3api head-object" ]; then
  while [ $# -gt 0 ]; do [ "$1" = "--key" ] && key=$2; shift; done
  if [ -n "\${AWS_STUB_FAIL:-}" ]; then echo "An error occurred (403) when calling the HeadObject operation: Forbidden" >&2; exit 254; fi
  f="$store/$(echo "$key" | tr / _)"
  [ -f "$f" ] || { echo "An error occurred (404) when calling the HeadObject operation: Not Found" >&2; exit 254; }
  wc -c < "$f" | tr -d ' '
elif [ "$1 $2" = "s3 cp" ]; then
  key=\${4#s3://test-bucket/}
  cp "$3" "$store/$(echo "$key" | tr / _)"
  [ -z "\${AWS_STUB_TRUNCATE:-}" ] || : > "$store/$(echo "$key" | tr / _)"
else
  echo "unexpected aws call: $*" >&2; exit 99
fi
`,
    { mode: 0o755 },
  );
  writeFileSync(join(dir, "file.age"), "age-encryption.org/v1 made-up bytes");
  return {
    dir,
    env: {
      ...process.env,
      PATH: `${join(dir, "bin")}:${process.env["PATH"] ?? ""}`,
      BACKUP_S3_ENDPOINT: "https://example.r2.cloudflarestorage.com",
      BACKUP_S3_BUCKET: "test-bucket",
      AWS_ACCESS_KEY_ID: "a".repeat(32),
      AWS_SECRET_ACCESS_KEY: "b".repeat(64),
    },
  };
}

function upload(bucket: ReturnType<typeof standInBucket>, keys: string[], extra = {}) {
  writeFileSync(join(bucket.dir, "keys.txt"), `${keys.join("\n")}\n`);
  return spawnSync("bash", [UPLOAD_PATH, "file.age", "keys.txt"], {
    cwd: bucket.dir,
    env: { ...bucket.env, ...extra },
    encoding: "utf8",
  });
}

void test("the upload script stores each key once and refuses to overwrite", () => {
  const bucket = standInBucket();
  const keys = ["daily/mantua-a.dump.age", "weekly/mantua-a.dump.age"];
  const first = upload(bucket, keys);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.deepEqual(readdirSync(join(bucket.dir, "bucket")).sort(), [
    "daily_mantua-a.dump.age",
    "weekly_mantua-a.dump.age",
  ]);
  // The same name again stops the run and leaves the stored object alone.
  writeFileSync(join(bucket.dir, "file.age"), "age-encryption.org/v1 different bytes, longer");
  const second = upload(bucket, ["daily/mantua-a.dump.age"]);
  assert.equal(second.status, 3);
  assert.match(second.stdout, /already exists; refusing to overwrite/);
  assert.equal(
    readFileSync(join(bucket.dir, "bucket", "daily_mantua-a.dump.age"), "utf8"),
    "age-encryption.org/v1 made-up bytes",
  );
  // A new name is stored beside it.
  assert.equal(upload(bucket, ["daily/mantua-b.dump.age"]).status, 0);
});

void test("the upload script stops when it cannot tell whether a name exists, or the stored size differs", () => {
  const blind = standInBucket();
  const denied = upload(blind, ["daily/mantua-a.dump.age"], { AWS_STUB_FAIL: "1" });
  assert.equal(denied.status, 1);
  assert.match(denied.stdout, /could not check/);
  assert.deepEqual(readdirSync(join(blind.dir, "bucket")), []);

  const short = standInBucket();
  const truncated = upload(short, ["daily/mantua-a.dump.age"], { AWS_STUB_TRUNCATE: "1" });
  assert.equal(truncated.status, 1);
  assert.match(truncated.stdout, /bytes in the bucket/);
});

void test("the synthetic test never touches production and deletes only synthetic objects", () => {
  assert.ok(!/BACKUP_DATABASE_URL|BACKUP_AGE_RECIPIENT|secrets\.DATABASE_URL/.test(SYNTHETIC_CODE));
  assert.ok(!/schedule:/.test(SYNTHETIC), "the synthetic test runs on a schedule");
  assert.match(SYNTHETIC, /workflow_dispatch/);
  assert.match(SYNTHETIC, /db-backup-upload\.sh synthetic\.dump\.age keys\.txt/);
  // Its uploads are forced under a synthetic prefix.
  assert.match(SYNTHETIC, /sed 's#\^daily\/#synthetic\/#'/);
  // The one delete is guarded to synthetic-lock/.
  const del = SYNTHETIC.indexOf("delete-object");
  assert.ok(del > 0 && SYNTHETIC.lastIndexOf("delete-object") === del);
  assert.ok(SYNTHETIC.lastIndexOf('case "$key" in synthetic-lock/*)', del) > 0);
});

void test("a stored backup is reported to the application, after the upload", () => {
  const upload = WORKFLOW.indexOf("db-backup-upload.sh backup.dump.age");
  const report = WORKFLOW.indexOf("/api/ops/backup-heartbeat");
  assert.ok(upload > 0 && report > upload, "the report does not follow the upload");
  // The success report is not sent from a step that runs after a failure.
  const stored = WORKFLOW.slice(
    WORKFLOW.indexOf("- name: Report the stored backup"),
    WORKFLOW.indexOf("- name: Report a failed run"),
  );
  assert.ok(!/if: (always|failure)\(\)/.test(stored));
  assert.match(stored, /ok: true/);
  assert.match(stored, /curl -sS -f /);
  // The synthetic test never reports: made-up rows are not a backup.
  assert.ok(!/backup-heartbeat/.test(SYNTHETIC));
});

void test("a malformed R2 key is named before any request, without printing it", () => {
  const bucket = standInBucket();
  const padded = upload(bucket, ["daily/mantua-a.dump.age"], {
    AWS_ACCESS_KEY_ID: `${"a".repeat(32)} `,
  });
  assert.equal(padded.status, 2);
  assert.match(padded.stdout, /BACKUP_S3_ACCESS_KEY_ID is 33 characters/);
  const wrong = upload(bucket, ["daily/mantua-a.dump.age"], {
    AWS_SECRET_ACCESS_KEY: "Zz_not-the-secret-value",
  });
  assert.equal(wrong.status, 2);
  assert.match(wrong.stdout, /BACKUP_S3_SECRET_ACCESS_KEY is 23 characters/);
  assert.ok(!wrong.stdout.includes("Zz_not-the-secret-value"));
  assert.deepEqual(readdirSync(join(bucket.dir, "bucket")), []);
});

void test("synthetic readback verifies both tables and fails on restore or fingerprint errors", () => {
  assert.match(SYNTHETIC_CODE, /AWS_DEFAULT_REGION: .*BACKUP_S3_REGION.*'auto'/);
  assert.match(SYNTHETIC_CODE, /pg_restore --single-transaction --exit-on-error/);
  assert.match(SYNTHETIC_CODE, /set -euo pipefail[\s\S]*psql -XqAt -v ON_ERROR_STOP=1/);
  assert.match(SYNTHETIC_CODE, /db-synthetic-fingerprint\.sql/);
  const sql = readFileSync(join(GITHUB, "scripts/db-synthetic-fingerprint.sql"), "utf8");
  assert.match(sql, /json_build_array\(row_id, note\)/);
  assert.match(sql, /pg_get_constraintdef/);
  assert.match(sql, /synthetic_notes_id_seq/);
});

void test("local recovery drill rejects input before invoking any database tools", () => {
  const path = join(GITHUB,"scripts/db-recovery-drill.sh");
  const result = spawnSync("bash",[path,"not-an-input"],{encoding:"utf8"});
  assert.equal(result.status,2);
  assert.match(result.stderr,/No arguments accepted/);
  const drill = readFileSync(path,"utf8");
  assert.match(drill,/env -i PATH=/);
  assert.match(drill,/listen_addresses=''/);
  assert.doesNotMatch(drill,/DATABASE_URL|BACKUP_AGE_RECIPIENT|aws s3|db-backup-upload/);
});
