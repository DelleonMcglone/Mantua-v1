/**
 * Helper for the db-backup workflow (D-191 item 4). No database access.
 *
 *   keys                      print this run's object keys, one a line
 *   check-url                 exit 1 if BACKUP_DATABASE_URL is not fit for pg_dump
 *   check-recipient           exit 1 if BACKUP_AGE_RECIPIENT is not an age public key
 *   check-file <path>         exit 1 if the file is not an encrypted, complete dump
 */
import { openSync, readSync, statSync } from "node:fs";

import {
  backupKeys,
  checkBackup,
  isAgeRecipient,
  refuseBackupUrl,
  runLabel,
} from "../lib/ops/backup-plan.ts";

const [command, arg] = process.argv.slice(2);
const fail = (message: string): never => {
  console.error(`backup: ${message}`);
  process.exit(1);
};

if (command === "keys") {
  console.log(backupKeys(new Date(), runLabel(process.env)).join("\n"));
} else if (command === "check-url") {
  const reason = refuseBackupUrl(process.env["BACKUP_DATABASE_URL"] ?? "");
  if (reason) fail(`BACKUP_DATABASE_URL refused: ${reason}`);
} else if (command === "check-recipient") {
  if (!isAgeRecipient(process.env["BACKUP_AGE_RECIPIENT"] ?? ""))
    fail("BACKUP_AGE_RECIPIENT is not an age public key (age1...)");
} else if (command === "check-file" && arg) {
  const buffer = Buffer.alloc(32);
  readSync(openSync(arg, "r"), buffer, 0, 32, 0);
  const result = checkBackup({ bytes: statSync(arg).size, head: buffer.toString("latin1") });
  if (!result.ok) fail(result.problems.join("; "));
  console.log(`backup: ${String(statSync(arg).size)} bytes, encrypted`);
} else {
  fail("usage: backup-plan keys | check-url | check-recipient | check-file <path>");
}
