/**
 * Task 020 — the trade quality run: every contract on the week's slate
 * assessed (Actionable, Investigate, Wait or Pass), and the track record
 * of the recorded calls and of the replay on settled contracts.
 *
 *   npm run trade:calls -w @mantua/server -- out=../trade-calls            (read-only)
 *   npm run trade:calls -w @mantua/server -- out=../trade-calls record=1   (records calls)
 *
 * With `record=1` it also re-assesses waits whose trigger has come (or
 * records their expiry) and inserts each new or changed call into the
 * insert-only `trade_calls` table. That is the only write. No order is
 * placed or prepared. Writes `trade-calls.md` and `trade-calls.json`. In
 * production it runs through `.github/workflows/trade-calls.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { costModelFromDb } from "../lib/costs/store.ts";
import { errorText } from "../lib/error-text.ts";
import { assessSlate } from "../lib/trade-quality/assess-read.ts";
import { liquidityHistory } from "../lib/trade-quality/history-read.ts";
import { renderReport } from "../lib/trade-quality/render.ts";
import { replayCalls } from "../lib/trade-quality/replay.ts";
import { payouts, recordedRows, scoreRecorded } from "../lib/trade-quality/track-read.ts";
import { trackRecord } from "../lib/trade-quality/track.ts";
import { runCalls } from "../lib/trade-quality/waits.ts";

const VENUE = "polymarket";
const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const missing = (e: unknown): null => {
  if (/does not exist/.test(errorText(e))) return null;
  throw e;
};

async function main(): Promise<void> {
  const out = arg("out", "../trade-calls");
  const record = arg("record", "0") === "1";
  const now = Date.now();
  const history = await liquidityHistory(db, VENUE, now).catch(missing);
  const run = history && record ? await runCalls(db, now, { history }) : null;
  const slate = run?.slate ?? (history ? await assessSlate(db, now, { history }) : null);
  const rows = (await recordedRows(db).catch(missing)) ?? [];
  const paid = (await payouts(db).catch(missing)) ?? new Map<string, number>();
  const recorded = trackRecord(scoreRecorded(rows, paid));
  const replay = trackRecord(history ? await replayCalls(db, now, await costModelFromDb(db)) : []);
  const recordedThisRun = run
    ? { recorded: run.recorded, waitsResolved: run.waitsResolved.length }
    : null;
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "trade-calls.md"),
    renderReport({ at: now, slate, recordedThisRun, recorded, replay }),
  );
  writeFileSync(
    join(out, "trade-calls.json"),
    `${JSON.stringify(
      {
        generatedAt: new Date(now).toISOString(),
        recordedThisRun,
        waitsResolved: run?.waitsResolved ?? [],
        slate: slate && { ...slate, all: slate.all.map((x) => x.assessment) },
        trackRecord: { recordedRows: rows.length, settledContracts: paid.size, recorded, replay },
      },
      null,
      2,
    )}\n`,
  );
  const count = (c: string) => slate?.all.filter((x) => x.assessment.call === c).length ?? 0;
  console.log(
    JSON.stringify({
      assessed: slate?.all.length ?? 0,
      actionable: count("Actionable"),
      investigate: count("Investigate"),
      wait: count("Wait"),
      pass: count("Pass"),
      recorded: recordedThisRun?.recorded ?? 0,
      recordedRows: rows.length,
      replayed: replay.calls,
      peakMemoryMb: Math.round(process.resourceUsage().maxRSS / 1024),
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
