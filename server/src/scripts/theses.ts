/**
 * Task 021 — the thesis run: an investment thesis for every Actionable,
 * Wait and Investigate call on the week's slate, and the reviews of
 * settled theses.
 *
 *   npm run theses -w @mantua/server -- out=../theses             (read-only)
 *   npm run theses -w @mantua/server -- out=../theses record=1    (records)
 *   npm run theses -w @mantua/server -- out=../theses samples=1   (the 20 constructed samples only)
 *
 * With `record=1` it records new thesis versions, marks invalidated ones,
 * and settles and reviews theses whose contract has settled, all as
 * inserts into the insert-only `theses` and `thesis_events` tables. No
 * order is placed or prepared. Writes `theses.md` and `theses.json`. In
 * production it runs through `.github/workflows/theses.yml`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { aggregate } from "../lib/thesis/aggregate.ts";
import { runTheses } from "../lib/thesis/generate-read.ts";
import { generateThesis } from "../lib/thesis/generate.ts";
import { renderReport, renderThesis } from "../lib/thesis/render.ts";
import { settleAndReview, storedReviews } from "../lib/thesis/review-read.ts";
import { samples } from "../lib/thesis/samples.ts";
import { liquidityHistory } from "../lib/trade-quality/history-read.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const missing = (e: unknown): null => {
  if (/does not exist/.test(errorText(e))) return null;
  throw e;
};

function writeSamples(out: string): void {
  const md = [
    "# Thesis samples for the hand review",
    "",
    "Twenty theses from constructed inputs (`server/src/lib/thesis/samples.ts`). None is a real opportunity.",
    "",
    ...samples().flatMap((s) => {
      const g = generateThesis(s.input);
      return g.ok
        ? renderThesis(g.thesis, s.name)
        : [`### ${s.name}`, "", `Refused: ${g.reason}`, ""];
    }),
  ];
  writeFileSync(join(out, "samples.md"), md.join("\n"));
}

async function main(): Promise<void> {
  const out = arg("out", "../theses");
  mkdirSync(out, { recursive: true });
  if (arg("samples", "0") === "1") {
    writeSamples(out);
    console.log(JSON.stringify({ samples: samples().length }));
    return;
  }
  const recording = arg("record", "0") === "1";
  const now = Date.now();
  const history = await liquidityHistory(db, "polymarket", now).catch(missing);
  const run = history ? await runTheses(db, now, { history, record: recording }) : null;
  const reviewed = history && recording ? await settleAndReview(db, now, { history }) : [];
  const stored = (await storedReviews(db).catch(missing)) ?? {
    reviews: [],
    aggregate: aggregate([]),
  };
  writeFileSync(
    join(out, "theses.md"),
    renderReport({
      at: now,
      recording,
      run,
      reviewed: reviewed.length,
      aggregate: stored.aggregate,
    }),
  );
  writeFileSync(
    join(out, "theses.json"),
    `${JSON.stringify({ generatedAt: new Date(now).toISOString(), recording, run, reviewed, reviews: stored }, null, 2)}\n`,
  );
  console.log(
    JSON.stringify({
      calls: run?.calls ?? {},
      theses: run?.theses.length ?? 0,
      refused: run?.refused.length ?? 0,
      recorded: run?.recorded.length ?? 0,
      invalidated: run?.invalidated.length ?? 0,
      reviewed: reviewed.length,
      storedReviews: stored.reviews.length,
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
