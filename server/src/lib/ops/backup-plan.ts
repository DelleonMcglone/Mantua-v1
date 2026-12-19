/**
 * The independent encrypted backup (D-191 item 4): which objects one
 * day's dump is stored as, and the checks a finished dump must pass.
 *
 * Retention is not enforced here. The uploader's credential can only
 * write, so it cannot delete or overwrite a backup; the bucket's
 * lifecycle rules expire each prefix (docs/runbooks/database-backup.md):
 *   daily/   7 days     weekly/  35 days     monthly/  400 days
 */

export const BACKUP_TIERS = [
  { prefix: "daily", keepDays: 7 },
  { prefix: "weekly", keepDays: 35 },
  { prefix: "monthly", keepDays: 400 },
] as const;

/** The smallest plausible encrypted dump; production measured 5,186 MB on 2026-12-19. */
export const MIN_BACKUP_BYTES = 50 * 1024 * 1024;

/** The first bytes of an `age` file. Anything else was not encrypted. */
export const AGE_HEADER = "age-encryption.org/v1";

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Object keys for the dump taken on `at` (UTC): always a daily copy, a
 * weekly copy on Sundays, a monthly copy on the 1st.
 */
export function backupKeys(at: Date): string[] {
  if (Number.isNaN(at.getTime())) throw new Error("backup date is not a valid date");
  const name = `mantua-${day(at)}.dump.age`;
  const keys = [`daily/${name}`];
  if (at.getUTCDay() === 0) keys.push(`weekly/${name}`);
  if (at.getUTCDate() === 1) keys.push(`monthly/${name}`);
  return keys;
}

/** An `age` public key. A private key must never be given to the uploader. */
export function isAgeRecipient(value: string): boolean {
  return /^age1[0-9a-z]{58}$/.test(value);
}

export interface BackupCheck {
  ok: boolean;
  problems: string[];
}

/** A finished dump is accepted only if it is encrypted and not implausibly small. */
export function checkBackup(input: { bytes: number; head: string }): BackupCheck {
  const problems: string[] = [];
  if (!input.head.startsWith(AGE_HEADER))
    problems.push("the file does not start with an age header: it is not encrypted");
  if (input.bytes < MIN_BACKUP_BYTES)
    problems.push(
      `the file is ${String(input.bytes)} bytes, under the ${String(MIN_BACKUP_BYTES)} byte floor: the dump is incomplete`,
    );
  return { ok: problems.length === 0, problems };
}

/**
 * A connection string fit for pg_dump: direct (Neon's pooled host cannot
 * run it) and read-only. Returns the reason it is refused, or null.
 */
export function refuseBackupUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "not a connection string";
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) return "not a Postgres connection string";
  if (url.hostname.includes("-pooler."))
    return "this is the pooled host; pg_dump needs the direct host (remove -pooler)";
  if (url.username === "neondb_owner")
    return "this is the owner role; the backup must use its own read-only role";
  return null;
}
