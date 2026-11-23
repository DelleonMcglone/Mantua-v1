/**
 * Task 031 — one event-monitor run in production: news (Task 030
 * findings), official status (Task 004 report and the injury feed) and
 * market (Task 012) events since the last run, routed and alerted, all
 * recorded in the insert-only event log. Writes `events-run.json`.
 *
 *   npm run events:run -w @mantua/server -- out=../events-run season=2026
 *
 * Calls and theses are recorded only under the owner's own switches
 * (TRADE_CALLS_RECORDING, THESIS_RECORDING set to 1). Phone push needs
 * the VAPID keys. In production it runs through
 * `.github/workflows/event-monitoring.yml` behind EVENT_MONITORING.
 * Nothing here changes a model input or touches an order.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../db/client.ts";
import { parseInjuries } from "../lib/adjust/injuries.ts";
import { errorText } from "../lib/error-text.ts";
import { runMonitor } from "../lib/events/run.ts";
import { parseCanonicalGames } from "../lib/odds/schedule.ts";
import { pushDeps } from "../lib/push/push-store.ts";
import { httpGet, NFLVERSE } from "../lib/research/fetch.ts";
import { parseCrosswalk } from "../lib/research/linking.ts";

const arg = (k: string, d: string) =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function main(): Promise<void> {
  const now = Date.now();
  const season = Number(arg("season", String(new Date(now - 60 * 86_400_000).getUTCFullYear())));
  const r = await runMonitor(
    db,
    {
      games: parseCanonicalGames(
        await httpGet(`${NFLVERSE}schedules/games.csv`),
        new Set([season]),
      ),
      crosswalk: parseCrosswalk(
        await httpGet(`${NFLVERSE}weekly_rosters/roster_weekly_${String(season)}.csv`),
      ),
      reportRows: parseInjuries(
        await httpGet(`${NFLVERSE}injuries/injuries_${String(season)}.csv`),
      ),
      flags: {
        recordCalls: process.env["TRADE_CALLS_RECORDING"] === "1",
        recordTheses: process.env["THESIS_RECORDING"] === "1",
      },
      push: pushDeps(db),
    },
    now,
  );
  const out = arg("out", "../events-run");
  mkdirSync(out, { recursive: true });
  const summary = {
    runId: r.runId,
    window: [new Date(r.since).toISOString(), new Date(r.until).toISOString()],
    events: r.events.map((e) => ({
      id: e.id,
      version: e.version,
      type: e.type,
      severity: e.severity,
      rule: e.severityRule,
      summary: e.summary,
    })),
    actions: r.actions.map((a) => a.said),
    alerts: r.alerts.map((a) => ({
      user: a.userId,
      priority: a.priority,
      title: a.title,
      deliverAfter: new Date(a.deliverAfterMs).toISOString(),
    })),
    latency: r.latency,
    stall: r.stall,
  };
  writeFileSync(join(out, "events-run.json"), JSON.stringify(summary, null, 2));
  console.log(
    `event monitor ${r.runId}: ${String(r.events.length)} events, ${String(r.actions.length)} actions, ${String(r.alerts.length)} alerts${r.latency.behind.length ? `; behind: ${r.latency.behind.join("; ")}` : ""}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
