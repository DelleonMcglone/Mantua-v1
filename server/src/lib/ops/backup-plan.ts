/**
 * The independent encrypted backup (D-191 item 4): which objects one
 * day's dump is stored as, and the checks a finished dump must pass.
 *
 * Retention is not enforced here: the bucket's lifecycle rules expire
 * each prefix (docs/runbooks/database-backup.md). The windows are
 * provisional until retention is cleared (D-191 addendum):
 *   daily/   7 days     weekly/  35 days     monthly/  400 days
 *
 * The uploader's credential can read, overwrite and delete in its one
 * bucket (the storage provider has no write-only credential), so nothing
 * here relies on the credential to protect a stored backup. Every run
 * writes names of its own, and the workflow refuses a name that exists.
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

/** `20261222T082013Z`: the time to the second, UTC, safe in an object name. */
const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");

/**
 * Object keys for the dump taken at `at` (UTC): always a daily copy, a
 * weekly copy on Sundays, a monthly copy on the 1st.
 *
 * The name carries the time to the second and, when given, the run that
 * made it, so two runs on one day (a rerun, a manual run beside the
 * scheduled one) never write the same name. The prefixes are what the
 * lifecycle rules match and do not change.
 */
export function backupKeys(at: Date, run?: string): string[] {
  if (Number.isNaN(at.getTime())) throw new Error("backup date is not a valid date");
  if (run !== undefined && !/^[A-Za-z0-9]{1,40}$/.test(run))
    throw new Error("backup run label must be 1 to 40 letters or digits");
  const name = `mantua-${stamp(at)}${run ? `-${run}` : ""}.dump.age`;
  const keys = [`daily/${name}`];
  if (at.getUTCDay() === 0) keys.push(`weekly/${name}`);
  if (at.getUTCDate() === 1) keys.push(`monthly/${name}`);
  return keys;
}

/** The label of one workflow run attempt, or undefined outside GitHub Actions. */
export function runLabel(env: Record<string, string | undefined>): string | undefined {
  const id = env["GITHUB_RUN_ID"];
  if (!id || !/^\d+$/.test(id)) return undefined;
  const attempt = env["GITHUB_RUN_ATTEMPT"];
  return `r${id}a${attempt && /^\d+$/.test(attempt) ? attempt : "1"}`;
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
