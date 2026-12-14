# Push notifications — operations (Phase 15, task 071, MX-004)

Web Push, standards only: RFC 8030 (the protocol), RFC 8291 (message
encryption), RFC 8292 (VAPID). Implemented in `server/src/lib/push/` on
`node:crypto`; no push library, no third-party relay. The push services
(Google's, Apple's, Mozilla's) see ciphertext and our application public
key, nothing else.

## Turning it on

```bash
npm run push:generate-keys -w @mantua/server
```

Copy the three lines into `server/.env` and the hosting environment:

| Variable            | What it is                                                    |
| ------------------- | ------------------------------------------------------------- |
| `VAPID_PUBLIC_KEY`  | base64url, the raw 65-byte P-256 point — sent to browsers     |
| `VAPID_PRIVATE_KEY` | base64url, the 32-byte scalar — signs every push; server only |
| `VAPID_SUBJECT`     | `mailto:` or `https:` contact a push service may use about us |

Without all three the feature is dark: `GET /api/push/config` answers
`enabled: false`, the client never asks for permission, the live-sync tick
runs no alert queries, and every dispatch returns `disabled`.

Run migration `0023_push_subscriptions.sql` (`npm run db:migrate -w
@mantua/server`; the Vercel build command runs it).

## Rotating the keys

A new pair invalidates every subscription: browsers holding the old key
get `410 Gone` on the next send, the dispatcher deletes those rows, and
each browser re-subscribes the next time its user opens the notification
settings. Rotate deliberately, announce it, and expect a quiet day.

## What is sent, and when

| Topic        | Trigger                                                                   | Tag (idempotency key)     |
| ------------ | ------------------------------------------------------------------------- | ------------------------- | --------- |
| `trades`     | a verified fill recorded on the activity spine (`market_buy`/`sell`)      | `trade:<txHash>`          |
| `agent`      | an agent trade, hedge or recommendation recorded on the spine             | `agent:<action>:<ref>`    |
| `settlement` | a position marked settled; a redeem                                       | `settlement:<positionId>` |
| `games`      | live-sync observes `scheduled → in_progress` or `→ final` for a held game | `game:<eventId>:kickoff   | final`    |
| `positions`  | live-sync finds a held side ≥ 10¢ from entry (per 10¢ step, per side)     | `position:<marketId>:<up  | down><n>` |

`push_deliveries` has a unique index on `(user_id, tag)`; the dispatcher
inserts there **before** sending, so two instances reacting to one fill
race for the row and exactly one sends. A replayed fill report, a re-run
cron tick, or a price that crosses the same step twice sends nothing.

Every message is a title, one sentence, and an in-app path
(`/?open=…`, see `client/src/lib/launch-route.ts`). Nothing in a push can
confirm or execute anything, and no push carries a balance, an address or
chain vocabulary (asserted in `notifications.test.ts`).

## Reading the logs

- `push: delivery failed` (warn) — one line per failed send with the
  outcome (`rate_limited`, `rejected`, `failed`) and the tag. A burst of
  `rejected` with HTTP 401/403 means the VAPID keys on the deployment do
  not match the key browsers subscribed with (a partial rotation).
- `push: activity notification failed` (warn) — the bridge threw; the
  activity row was still written.
- The live-sync response carries `gameAlerts` per league and
  `positionAlerts` for the tick.

## Per-instance costs

One `SELECT` per user per push, one `INSERT` per delivery, one HTTPS
POST per subscribed browser. The position pass runs one join over open
positions and one `DISTINCT ON` over pool prices per tick; it is skipped
entirely when keys are absent.

## Privacy

A subscription row is the push service URL and two opaque keys, tied to
the user id; it is deleted on unsubscribe, on cascade with the user, and
when the service reports it gone. `user_agent` is stored (capped at 200
characters) so a user can tell their phone from their laptop in a future
settings view. No payload is stored; the delivery log keeps only the tag.

## The in-app inbox (2026-12-13)

Every message the dispatcher handles (`server/src/lib/push/dispatch.ts`) is stored in the `notifications` table (migration 0061) before any push is attempted. The inbox does not need VAPID keys or a browser subscription: with push off, a muted topic or no subscription, the user still finds the notification under the bell in the header.

- **What writes rows:** the same recorded events that push: the activity spine (confirmed trades, agent trades and hedges, settlements, claims), the live-sync passes (kickoff, final, position alerts) and the event monitor's alerts. A trade or agent action recorded as failed adds an alert to the inbox only; it is not pushed. Nothing is written from chat text.
- **Once only:** `(user_id, tag)` is unique, the same tag the push delivery log uses.
- **API:** `GET /api/notifications` (latest rows and the unread count) and `POST /api/notifications/read` (`{ ids }` or `{ all: true }`), signed-in users only.
- **Client:** `client/src/features/notifications/NotificationBell.tsx`. It reads every 20 seconds while the tab is visible, on focus, and shortly after a trade or agent action; rows that arrive while the app is open show as a toast for six seconds.
- **Paper activity:** the `mode` column and the "Paper trade" label exist, but nothing writes `paper` rows yet. The paper engine records to the ledger, not the activity spine.
- **Not built yet:** the agent-activity detail view ("View agent reasoning"), per-category preferences for the inbox (push topics still apply to push only), authorization-request and system notifications, the daily summary, email.

## Paper trades, the agent record and inbox switches (2026-12-14)

- **Paper trades.** `placePaperTrade` and `settleDuePaperPositions`
  (lib/paper/paper-store.ts) write to the inbox from the rows they just
  stored: a user's fill is a "Paper trade" confirmation, an agent's fill is
  an agent action, a settled position is a settlement. All carry mode
  `paper`. They are inbox-only; nothing is pushed for paper activity.
- **The agent record.** An agent action's row keeps `data.agentDetail`
  (lib/notifications/agent-detail.ts): the action, exposure before and
  after, the reasoning stored with the fill, the trigger, the
  authorization, paper or live, and the market source. The API returns it
  as `detail`, and the bell shows "View agent reasoning". A live agent
  trade records no reasoning today, so its record says so.
- **Switches.** `notification_preferences` (0066) holds one row per user;
  a category missing from it is on. `GET` and `PATCH
  /api/notifications/preferences` read and save it, and the inbox store
  skips a category that is off. A failure is always stored. Browser push
  keeps its own switches per browser.

## The daily summary (2026-12-14)

`GET /api/cron/daily-summary` (cron secret) writes one inbox notification
for each user with recorded activity in the last 24 hours, counted from
the activity table and the paper tables (lib/notifications/daily-summary.ts).
The `daily-summary` Actions workflow calls it at 13:05 UTC. The tag is
`daily:<UTC day>`, so a second run writes nothing. Inbox only, and the
"Daily portfolio summary" switch turns it off. To stop it for everyone,
disable the workflow.

## Authorization requests and probability changes (2026-12-14)

- **Authorization requests.** Every preview the agent saves
  (lib/agent/confirmation-store.ts, `onPreviewSaved`) writes "Your agent
  needs your approval" for the session's user
  (lib/notifications/approval-requests.ts). It grants nothing: the
  confirmation is still the user's own message in the chat.
- **Probability changes.** The live-sync tick runs
  `runProbabilityAlerts` (lib/notifications/probability-alerts.ts): for a
  game a user holds, live or paper, whose recorded sportsbook line
  (market_observations) moved five points or more in 24 hours, one
  notification a day per side and direction. Inbox only.
- **Alerts without push keys.** The game-event and position-alert passes
  used to stop when VAPID keys were not set. They now run regardless, so
  the inbox gets them on any deployment.

## Email (2026-12-14)

Off for every user until they turn it on in the profile ("Email me the
daily summary and failed actions"). Only those two kinds are emailed; the
rest stay in the app. The switch is the `email` key in
`notification_preferences.topics`, and it cannot be turned on for an
account with no address (`users.email`). Mail goes through Resend with
the existing `RESEND_API_KEY` and sender (lib/notifications/email.ts); with
no key nothing is sent. The Resend idempotency key is the notification's
tag plus the address.

