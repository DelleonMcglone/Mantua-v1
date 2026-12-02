import type { Page } from "@playwright/test";
import type { EventsView } from "../src/features/events/events-core.ts";

/**
 * Task 031 — the events API as the server returns it: one high-priority
 * alert (a quarterback ruled out) with what Mantua did, the event behind
 * it with its two sources, an unexplained market move, and the last run.
 */
export const VIEW: EventsView = {
  runs: [
    {
      at: "2026-11-29T15:00:00.000Z",
      status: "ok",
      detail: "within targets",
      latency: {
        news: { n: 1, p50: 4, p95: 4, targetMinutes: 15 },
        status: { n: 1, p50: 6, p95: 6, targetMinutes: 15 },
        market: { n: 1, p50: 2, p95: 2, targetMinutes: 10 },
        alert: { n: 1, p50: 0, p95: 0, targetMinutes: 5 },
      },
    },
  ],
  alerts: [
    {
      id: 7,
      priority: "high",
      title:
        "High priority: Carson Beck (QB, ARI): questionable → Out (starting quarterback status) (2 sources)",
      happened: [
        "Carson Beck (QB, ARI): questionable → Out (starting quarterback status) (2 sources)",
      ],
      affects: [
        "games 2026_12_WAS_ARI",
        "paper position on 2026_12_WAS_ARI: −$4.20 if home wins, +$5.80 if away wins",
      ],
      mantuaDid: [
        "invalidated trade preview PV-ARI",
        "re-evaluated the wait on tok-ari: Wait → Investigate (not recorded: TRADE_CALLS_RECORDING is off)",
      ],
      link: "/ops/events?event=E-beck",
      mode: "new",
      createdAt: "2026-11-29T15:00:00.000Z",
      deliverAfter: "2026-11-29T15:00:00.000Z",
      deliveries: [
        { channel: "in_app", outcome: "shown", detail: "listed in the app" },
        {
          channel: "push",
          outcome: "not_applicable",
          detail: "operator alerts are shown in-app only",
        },
      ],
    },
  ],
  events: [
    {
      id: "E-beck",
      version: 2,
      type: "injury_status",
      severity: "high",
      rule: "S-1 quarterback status",
      summary:
        "Carson Beck (QB, ARI): questionable → Out (starting quarterback status) (2 sources)",
      gameIds: ["2026_12_WAS_ARI"],
      at: "2026-11-29T14:40:00.000Z",
      detectedAt: "2026-11-29T14:50:00.000Z",
      sources: ["news: research_finding (established)", "status: official_report (official)"],
      reaction: { movePoints: -0.05, judgement: "moved" },
      actions: [
        { kind: "invalidate_preview", target: "PV-ARI", said: "invalidated trade preview PV-ARI" },
      ],
    },
    {
      id: "E-move",
      version: 1,
      type: "unexplained_move",
      severity: "medium",
      rule: "S-3 unexplained move",
      summary:
        "home-win mid moved -3.5 points in 15 minutes; no matching news or status: the market may know something Mantua doesn't",
      gameIds: ["2026_12_KC_BUF"],
      at: "2026-11-29T14:55:00.000Z",
      detectedAt: "2026-11-29T15:00:00.000Z",
      sources: ["market: venue_book"],
      reaction: { movePoints: null, judgement: "no_market_data" },
      actions: [
        {
          kind: "timing_flag",
          target: "2026_12_KC_BUF",
          said: "updated the information-timing flag for 2026_12_KC_BUF",
        },
      ],
    },
  ],
};

/** Scripts GET /api/ops/events; records the bearer token sent. */
export async function mockEventsApi(page: Page): Promise<{ auth: (string | null)[] }> {
  const auth: (string | null)[] = [];
  await page.route("**/api/ops/events**", async (route) => {
    auth.push(route.request().headers()["authorization"] ?? null);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(VIEW),
    });
  });
  return { auth };
}
