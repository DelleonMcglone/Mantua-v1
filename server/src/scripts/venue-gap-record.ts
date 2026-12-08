/**
 * Venue-gap recorder — record both venues' NFL books for a while.
 *
 *   VENUE_GAP_RECORDING=1 npm run venue-gap:record -w @mantua/server -- minutes=350
 *
 * Polymarket: the Task 012 feed (public endpoints and stream, no key), with
 * REST confirmation every 30 s and a changed book stored at most once a
 * minute. Kalshi: the same feed over Kalshi's public REST books, polled
 * every 10 s, ONLY when `kalshi/gate.ts` issues a permit (the owner's
 * KALSHI_RECORDING switch and Kalshi's written authorization, recorded).
 * Without one, no Kalshi request is made and the summary says why.
 *
 * Off unless VENUE_GAP_RECORDING=1. Skips at once when no game's window
 * (kickoff − 48 h to kickoff + 4 h) overlaps the run. Read-only; prints a
 * JSON summary.
 */

import { db } from "../db/client.ts";
import { env } from "../env.ts";
import { errorText } from "../lib/error-text.ts";
import { feeScheduleHook } from "../lib/costs/feed-hook.ts";
import { contractSpecHook } from "../lib/contract-spec/feed-hooks.ts";
import { VenueFeed } from "../lib/venue-data/feed.ts";
import { realHttp } from "../lib/venue-data/http.ts";
import { kalshiPermit } from "../lib/venue-data/kalshi/gate.ts";
import { kalshiAdapter } from "../lib/venue-data/kalshi/rest.ts";
import { polymarketAdapter } from "../lib/venue-data/polymarket/adapter.ts";
import { realStreamDeps } from "../lib/venue-data/polymarket/stream-real.ts";
import { RECORDER, recorderWindow, worthRecording } from "../lib/venue-data/recorder.ts";
import { runFeed } from "../lib/venue-data/runner.ts";
import { pgSink } from "../lib/venue-data/store.ts";
import { APPROVED_WORDING_TEMPLATES } from "../lib/venue-data/templates.ts";
import { MANTUA_USER_AGENT } from "../lib/venues/polymarket-gamma.ts";

/** GitHub-hosted jobs stop at 360 minutes. */
const MAX_MINUTES = 355;

function minutesArg(): number {
  const raw = process.argv.find((a) => a.startsWith("minutes="))?.slice("minutes=".length);
  const m = raw === undefined ? 60 : Number(raw);
  if (!Number.isFinite(m) || m <= 0 || m > MAX_MINUTES)
    throw new Error(`minutes must be in (0, ${String(MAX_MINUTES)}]`);
  return m;
}

const now = () => Date.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  if (env.VENUE_GAP_RECORDING !== "1") {
    console.log(JSON.stringify({ skipped: "VENUE_GAP_RECORDING is not 1: no venue request made" }));
    return;
  }
  const minutes = minutesArg();
  const durationMs = minutes * 60_000;
  const sink = pgSink(db);
  const start = now();
  const games = await sink.games({
    from: start - RECORDER.afterKickoffMs,
    to: start + durationMs + RECORDER.beforeKickoffMs,
  });
  if (
    !worthRecording(
      games.map((g) => g.kickoffMs),
      start,
      durationMs,
    )
  ) {
    console.log(JSON.stringify({ skipped: "no NFL game within 48 h of this run" }));
    return;
  }

  const http = realHttp(MANTUA_USER_AGENT);
  const stream = realStreamDeps();
  const poly = polymarketAdapter(http, stream);
  const polyFeed = new VenueFeed({
    adapter: poly,
    sink,
    now,
    approved: APPROVED_WORDING_TEMPLATES,
    snapshotMinIntervalMs: RECORDER.snapshotMinIntervalMs,
  });
  const specHook = contractSpecHook(db, http, now);
  const feeHook = feeScheduleHook(db, now);
  const runs: Promise<Record<string, unknown>>[] = [
    runFeed(polyFeed, {
      now,
      sleep,
      durationMs,
      refreshEveryMs: RECORDER.polymarketRefreshMs,
      window: () => recorderWindow(now()),
      afterDiscover: async (r) => {
        await specHook(r);
        await feeHook(r);
      },
      onHookError: (e) => {
        console.error(JSON.stringify({ venue: "polymarket", hook: true, error: errorText(e) }));
      },
      openStream: (ids) => {
        if (!poly.stream) throw new Error("the Polymarket adapter has no stream");
        return poly.stream(ids, polyFeed.onEvent, polyFeed.onNotice);
      },
    }).then((counts) => ({
      venue: "polymarket",
      ...counts,
      followed: polyFeed.followed().length,
      writeErrors: polyFeed.writeErrors,
    })),
  ];

  const gate = kalshiPermit(env);
  if (gate.ok) {
    const kalshiFeed = new VenueFeed({
      adapter: kalshiAdapter(gate.permit, { http, now, games: (w) => sink.games(w) }),
      sink,
      now,
      approved: APPROVED_WORDING_TEMPLATES,
      snapshotMinIntervalMs: RECORDER.snapshotMinIntervalMs,
    });
    // A REST-only feed is "connected" while its reads succeed; heartbeats and
    // stale-book incidents carry the rest.
    kalshiFeed.connected = true;
    runs.push(
      runFeed(kalshiFeed, {
        now,
        sleep,
        durationMs,
        refreshEveryMs: RECORDER.kalshiRefreshMs,
        window: () => recorderWindow(now()),
      }).then((counts) => ({
        venue: "kalshi",
        authorization: gate.permit.reference,
        ...counts,
        followed: kalshiFeed.followed().length,
        writeErrors: kalshiFeed.writeErrors,
      })),
    );
  }

  const results = await Promise.all(runs);
  console.log(
    JSON.stringify({
      minutes,
      venues: results,
      ...(gate.ok ? {} : { kalshi: { off: gate.reason } }),
    }),
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
