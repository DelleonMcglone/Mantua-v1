/**
 * Task 001 follow-up — load a dump of the historical odds tables into the
 * database DATABASE_URL names, spending no provider credits.
 *
 *   npm run odds:restore -w @mantua/server -- dir=../odds-dump [dry=1]
 *
 * `dir` holds `<table>.ndjson.gz` for canonical_games,
 * odds_snapshot_fetches, raw_odds_snapshots, no_vig_probabilities and
 * consensus_probabilities (`scripts/odds-dump.sh` writes them). Existing
 * rows are skipped, so a re-run resumes. `dry=1` (the default) rolls
 * everything back and prints what would be inserted; `dry=0` keeps it.
 * In production it runs only through `.github/workflows/odds-restore.yml`.
 */

import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { restoreDump } from "../lib/odds/restore.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const dir = arg("dir", "../odds-dump");
  const dry = arg("dry", "1") !== "0";
  const tables = await restoreDump(db, dir, dry);
  for (const t of tables) console.log(JSON.stringify({ dry, ...t }));
  console.log(
    dry
      ? "Dry run: every table was rolled back. Nothing was written."
      : `Restored: ${String(tables.reduce((a, t) => a + t.inserted, 0))} rows inserted.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
