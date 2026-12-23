/**
 * Task 031 — scratch-database seed for the monitor run test: a quarterback
 * finding on 2026_12_WAS_ARI (Task 030), a mapped Cardinals contract whose
 * mid jumps five points with no news nearby on that contract's window, an
 * open trade preview on it, and an open Wait call (Task 020).
 */

import * as schema from "../../db/schema/index.ts";
import type { DB } from "../../db/client.ts";
import { testWipe } from "../test-wipe.ts";

export const WIPE_EVENTS = testWipe(
  [
    "monitor_runs",
    "monitor_events",
    "monitor_actions",
    "monitor_alert_deliveries",
    "monitor_alerts",
    "event_alert_settings",
    "preview_event_invalidations",
    "event_timing_flags",
    "research_findings",
    "trade_calls",
    "trade_preview_decisions",
    "trade_previews",
    "venue_top_of_book",
    "venue_trades",
    "venue_feed_incidents",
    "venue_contract_mappings",
  ],
  { cascade: true },
);
const GAME = "2026_12_WAS_ARI";
const KICK = Date.parse("2026-11-29T21:25:00Z");

/** @param now the run's time */
export async function seedMonitor(db: DB, now: number): Promise<void> {
  await db.insert(schema.researchFindings).values({
    key: "F-beck",
    version: 1,
    runId: "RR-test",
    status: "active",
    claim: "ESPN lists Carson Beck (QB) as out.",
    type: "injury_status",
    entities: { gameIds: [GAME], teamKeys: ["nfl:ARI"], playerIds: ["00-0041561"] },
    publishedAt: new Date(now - 20 * 60_000),
    retrievedAt: new Date(now - 15 * 60_000),
    sources: [
      {
        recordId: "r",
        sourceId: "espn_site",
        url: null,
        outlet: "ESPN",
        tier: "established",
        publishedMs: now - 20 * 60_000,
        excerpt: "Carson Beck (QB) status: Out.",
      },
    ],
    statusClass: "out",
    importance: "high",
    inMantua: { reflected: "no", detail: "" },
    priced: {
      judgement: "no_market_data",
      movePoints: null,
      venue: null,
      fromMs: null,
      toMs: null,
      threshold: 0.02,
    },
    recordedAt: new Date(now - 10 * 60_000),
  });
  await db.insert(schema.venueContractMappings).values({
    venue: "polymarket",
    contractId: "tok-ari",
    status: "mapped",
    canonicalGameId: GAME,
    outcome: { kind: "winner", teamKey: "nfl:ARI" },
    templateId: "T1",
    template: "winner",
  });
  const tob = (ms: number, mid: number) => ({
    venue: "polymarket",
    contractId: "tok-ari",
    venueTs: new Date(ms),
    receivedAt: new Date(ms),
    bestBid: String(mid - 0.01),
    bestAsk: String(mid + 0.01),
    bidSize: "1000",
    askSize: "1000",
    termsEffectiveDate: "2026-11-01",
  });
  const rows = [];
  for (let t = now - 6 * 3_600_000; t <= now - 600_000; t += 300_000) rows.push(tob(t, 0.55));
  rows.push(tob(now - 60_000, 0.5));
  await db.insert(schema.venueTopOfBook).values(rows);
  await db.insert(schema.tradePreviews).values({
    id: "PV-ARI",
    createdAt: new Date(now - 30_000),
    expiresAt: new Date(now + 30_000),
    settingsVersion: 1,
    accountId: "paper-a",
    contractId: "tok-ari",
    side: "yes",
    kind: "limit",
    quantity: "10",
    call: "Wait",
    preview: {},
    sources: {},
  });
  await db.insert(schema.tradeCalls).values({
    contractId: "tok-ari",
    side: "yes",
    gameId: GAME,
    asOf: new Date(now - 3_600_000),
    kickoffAt: new Date(KICK),
    kind: "call",
    call: "Wait",
    rulesVersion: 1,
    triggerAt: new Date(KICK - 90 * 60_000),
    facts: {},
    assessment: {},
  });
}
