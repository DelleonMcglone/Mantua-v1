/**
 * Task 012 (D-164) — run the live Polymarket feed for a while.
 *
 *   VENUE_DATA_ENABLED=1 npm run venue-data:run -w @mantua/server -- minutes=330
 *
 * Discovers NFL game contracts kicking off from six hours ago to eight days
 * ahead, maps them (unclear wording goes to the review queue), streams the
 * public market channel, refreshes every book by REST each minute and
 * writes heartbeats. After each discovery it keeps every mapped contract's
 * spec current and checks new settlements (Task 013). Read-only:
 * documented public endpoints, no key, no
 * wallet. Off unless VENUE_DATA_ENABLED=1; prints a JSON summary.
 */

import { db } from "../db/client.ts";
import { env } from "../env.ts";
import { errorText } from "../lib/error-text.ts";
import { feeScheduleHook } from "../lib/costs/feed-hook.ts";
import { contractSpecHook } from "../lib/contract-spec/feed-hooks.ts";
import { VenueFeed } from "../lib/venue-data/feed.ts";
import { realHttp } from "../lib/venue-data/http.ts";
import { polymarketAdapter } from "../lib/venue-data/polymarket/adapter.ts";
import { realStreamDeps } from "../lib/venue-data/polymarket/stream-real.ts";
import { runFeed } from "../lib/venue-data/runner.ts";
import { pgSink } from "../lib/venue-data/store.ts";
import { APPROVED_WORDING_TEMPLATES } from "../lib/venue-data/templates.ts";
import { MANTUA_USER_AGENT } from "../lib/venues/polymarket-gamma.ts";

const HOUR = 3_600_000;
const MAX_MINUTES = 720;

function minutesArg(): number {
  const raw = process.argv.find((a) => a.startsWith("minutes="))?.slice("minutes=".length);
  const m = raw === undefined ? 60 : Number(raw);
  if (!Number.isFinite(m) || m <= 0 || m > MAX_MINUTES)
    throw new Error(`minutes must be in (0, ${String(MAX_MINUTES)}]`);
  return m;
}

async function main(): Promise<void> {
  if (env.VENUE_DATA_ENABLED !== "1") {
    console.log(JSON.stringify({ skipped: "VENUE_DATA_ENABLED is not 1: no venue request made" }));
    return;
  }
  const minutes = minutesArg();
  const stream = realStreamDeps();
  const http = realHttp(MANTUA_USER_AGENT);
  const adapter = polymarketAdapter(http, stream);
  const feed = new VenueFeed({
    adapter,
    sink: pgSink(db),
    now: () => Date.now(),
    approved: APPROVED_WORDING_TEMPLATES,
  });
  const specHook = contractSpecHook(db, http, () => Date.now());
  const feeHook = feeScheduleHook(db, () => Date.now());
  const counts = await runFeed(feed, {
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    durationMs: minutes * 60_000,
    window: () => ({ from: Date.now() - 6 * HOUR, to: Date.now() + 8 * 24 * HOUR }),
    afterDiscover: async (r) => {
      await specHook(r);
      await feeHook(r);
    },
    onHookError: (e) => {
      console.error(JSON.stringify({ task: "013", error: errorText(e) }));
    },
    openStream: (ids) => {
      if (!adapter.stream) throw new Error("the Polymarket adapter has no stream");
      return adapter.stream(ids, feed.onEvent, feed.onNotice);
    },
  });
  console.log(
    JSON.stringify({
      venue: "polymarket",
      minutes,
      ...counts,
      followed: feed.followed().length,
      writeErrors: feed.writeErrors,
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
