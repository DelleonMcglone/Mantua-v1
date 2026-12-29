/**
 * A restored backup brings deleted accounts back. Before restoring, save the
 * list from the current database; after restoring, apply it.
 *
 *   npx tsx server/src/scripts/account-deletions-replay.ts export > deletions.json
 *   npx tsx server/src/scripts/account-deletions-replay.ts apply deletions.json
 *
 * The list holds random account ids and times, nothing that names a person.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { db } from "../db/client.ts";
import { exportDeletions, replayDeletions } from "../lib/account-deletion/replay.ts";

const [mode, file] = process.argv.slice(2);
if (mode === "export") {
  process.stdout.write(`${JSON.stringify(await exportDeletions(db), null, 2)}\n`);
} else if (mode === "apply" && file) {
  const list = z
    .array(z.object({ userId: z.uuid(), loginDeletedAt: z.iso.datetime({ offset: true }) }))
    .parse(JSON.parse(await readFile(file, "utf8")));
  const done = await replayDeletions(db, list);
  process.stdout.write(`${JSON.stringify(done)}\n`);
  if (done.failed.length > 0) process.exitCode = 1;
} else {
  process.stderr.write("usage: account-deletions-replay.ts export | apply <file>\n");
  process.exitCode = 1;
}
process.exit();
