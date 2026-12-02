/**
 * Task 012 (D-164) — print one game's cross-venue view at a time, with the
 * Task 008 synthesis as the live recorder stored it. Evaluation and
 * monitoring code, so it may read the Task 010 shadow store (D-162); the
 * operator route cannot, and returns the view without the synthesis.
 *
 *   npm run venue-data:cross-venue -w @mantua/server -- game=2026_11_MIA_BUF asOf=2026-11-22T17:00:00Z
 */

import { and, desc, eq, lte } from "drizzle-orm";
import { db } from "../db/client.ts";
import { liveModelForecasts } from "../db/schema/live-calibration.ts";
import { errorText } from "../lib/error-text.ts";
import { parseAsOf, parseId } from "../lib/venue-data/ops-params.ts";
import { getCrossVenue, type SynthesisLoader } from "../lib/venue-data/read-cross-venue.ts";

const arg = (k: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);

const loadSynthesis: SynthesisLoader = async (gameId, asOf) => {
  const t = liveModelForecasts;
  const row = (
    await db
      .select()
      .from(t)
      .where(and(eq(t.model, "synthesis"), eq(t.gameId, gameId), lte(t.recordedAt, new Date(asOf))))
      .orderBy(desc(t.recordedAt))
      .limit(1)
  ).at(0);
  return row
    ? {
        pHome: row.pHomeWin,
        recordedAt: row.recordedAt.getTime(),
        decision: row.decision,
        version: row.modelVersion,
      }
    : null;
};

async function main(): Promise<void> {
  const game = parseId(arg("game"), "game");
  const asOf = parseAsOf(arg("asOf"), Date.now());
  if (!game.ok) throw new Error(game.error);
  if (!asOf.ok) throw new Error(asOf.error);
  const view = await getCrossVenue(db, game.value, asOf.value, loadSynthesis);
  console.log(JSON.stringify(view ?? { error: "unknown game" }, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
