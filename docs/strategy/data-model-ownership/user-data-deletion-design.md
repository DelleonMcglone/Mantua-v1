# User data deletion: design (D-191 item 6, E-6)

Built on 2026-12-29 (D-202) in `server/src/lib/account-deletion`. The
sections below are the design as written before the build. It differs in
these ways:

- The `users` row is kept as an anonymous placeholder instead of being
  deleted, so trade records keep their parent and no ledger guard changes.
- Trade, transaction and position records are kept. The design deleted
  those that cascade.
- The person cancels with a button. Signing in does not cancel.
- The login is deleted first and the records 25 hours later, so an access
  token that outlives its login cannot recreate the account.
- `forecasts` keep the random account id. It leads only to the placeholder.
- The two alert tables accept a delete only for the account being erased,
  through their own trigger, and so do an alert's deliveries. The operator's rows still refuse every delete.
- The database drops new activity, notification and alert rows for an erased account, because settlement still walks the trades it leaves behind.
- The app has no command to erase an account for someone who writes in.
  Support asks them to use the profile page. An account under review needs
  an engineer.

D-191 item 6 makes user data deletion a requirement for general public
launch readiness.

## Today

- There is no deletion or anonymisation code.
- Every user record hangs off `users.id` (Privy identity, wallet address).
- A plain `DELETE FROM users` would remove part of a user's data, leave
  part behind, and be refused outright by several tables.

### What a user row's deletion does now

| Group                                                     | Tables                                                                                                                                                                                                                                                 | Behaviour                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Cascades                                                  | `user_preferences`, `chat_sessions`, `chat_messages`, `push_subscriptions`, `notifications`, `legal_acceptances`, `agent_wallets`, `agent_policies`, `activity`, `portfolio_transactions`, `market_positions`, `paper_portfolios` and their children   | Deleted with the user                          |
| Set null                                                  | `support_tickets`, `circle_executions`                                                                                                                                                                                                                 | Row stays, link removed; the ticket text stays |
| Keyed by wallet address or a text user id, no foreign key | `market_fills`, `market_comments`, `mantua_audit_log` (holds IP address and user agent), `daily_wallet_spend`, `forecasts`, `monitor_alerts`, `event_alert_settings`                                                                                   | Untouched                                      |
| No link to a user                                         | `waitlist` (email)                                                                                                                                                                                                                                     | Untouched                                      |
| Delete blocked by trigger                                 | `market_fills` (0022), `forecasts` (0033), `monitor_alerts`, `event_alert_settings` (0055), `assistant_*` (0056), `decisions`, `watchlist_entries` (0057), `paper_sim_*`, `trade_previews` (0052, 0053), `ledger_events`, `portfolio_audit_log` (0048) | The delete fails                               |

Not yet known: whether `account_id` or `conversation_id` in the
operator-only tables (`assistant_*`, `decisions`, `ledger_events`) ever
holds an end user's id. Today those surfaces are operator-only, so the
expected answer is no. This must be confirmed against production before
the design is built.

### Outside the database

| Processor                  | Holds                                                  | Deletion path                                                      |
| -------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| Privy                      | Login identity, linked accounts                        | Privy's user deletion API                                          |
| Circle                     | Agent wallet and its history                           | Wallets cannot be deleted; they can be emptied and abandoned       |
| Arc (on-chain)             | Trades, positions, transfers by address                | Cannot be deleted                                                  |
| Anthropic                  | Chat text sent for inference                           | Per the API retention terms; no per-user deletion call from Mantua |
| Web Push services          | Subscription endpoints                                 | Removed when Mantua stops sending; the row is deleted              |
| Resend                     | Waitlist emails sent                                   | Provider-side log retention                                        |
| Support webhook (optional) | Ticket summaries POSTed by `lib/support/escalation.ts` | Whatever receives the webhook; must be listed before launch        |
| Host logs                  | Request logs, ticket summaries logged at escalation    | Expire on the host's log retention                                 |

## Proposed design

### Principle

Delete what identifies the person. Keep, without identity, what Mantua
must keep: the financial and settlement record, and the append-only
audit and forecasting records whose integrity other controls depend on.
Never weaken an append-only trigger to do it.

### Three classes

| Class     | Rule                                     | Tables                                                                                                                                                          |
| --------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Delete | Removed                                  | The cascade group; `market_comments`; `daily_wallet_spend`; `event_alert_settings`; `monitor_alerts` for the user; `waitlist` row by email; support ticket text |
| 2. Sever  | Row kept; the link to the person removed | `support_tickets` (text removed, counters kept), `circle_executions`, `mantua_audit_log` (IP and user agent removed)                                            |
| 3. Keep   | Kept as is, keyed by wallet address      | `market_fills`, on-chain mirrors, `forecasts`                                                                                                                   |

Class 3 rests on one fact: a wallet address alone is public on-chain and
is not removed by deleting it from Mantua. What Mantua can do is delete
the row that ties the address to a person (`users`, Privy). After that
the fills are records of an address, like any block explorer's. **Whether
that is sufficient under the laws that apply is a legal question** and is
listed below.

### Tables behind delete-blocking triggers

Two different cases:

- **User-keyed and personal** (`monitor_alerts`, `event_alert_settings`,
  `watchlist_entries` if they ever hold end users): these are in class 1
  and need a narrow, audited exception. Proposed: one `SECURITY DEFINER`
  function, `erase_user(user_id)`, that is the only thing allowed past
  the trigger, sets a transaction-local flag the trigger checks, and
  writes one row to an erasure log. No other code path can set the flag.
- **Record-keeping** (`market_fills`, `forecasts`, `ledger_events`,
  `portfolio_audit_log`, `paper_sim_*`, `trade_previews`, `assistant_*`,
  `decisions`): not deleted. The triggers stay exactly as they are.

### Flow

1. The user asks in the app (settings) or by support ticket. Identity is
   the signed-in session.
2. Preconditions, each shown to the user: no open position, no unsettled
   market, no pending withdrawal, agent wallet balance withdrawn. The
   request waits until they are met. Mantua does not move funds for the
   user.
3. A grace period (proposed 14 days) during which signing in cancels it.
4. `erase_user` runs in one transaction: class 1 deletes, class 2
   severs, then the `users` row.
5. After commit: delete the Privy user; drop push subscriptions; record
   the Circle wallet as abandoned.
6. One row in `user_erasures`: a random id, the time, table counts, the
   processor steps and their results. No user id, wallet or email.
7. Backups: an erased user reappears if a backup is restored. The
   erasure log is replayed after any restore. This ties to E-5.

### What the user is told

Plainly, before confirming: what is deleted, what is kept and why
(trades are on a public chain; fills are kept as records of an address),
and that chat text already sent for inference is governed by the
provider's retention.

## Owner decisions needed before building

1. Is keeping `market_fills` and `forecasts` by wallet address acceptable
   (counsel)? The alternative, replacing addresses with a one-way token,
   breaks reconciliation with the chain.
2. The grace period length.
3. Retention of support ticket text after erasure (proposed: none).
4. Whether `mantua_audit_log` IP addresses get a fixed retention window
   for everyone, independent of deletion (ties to D-191 item 7).
5. Which laws Mantua designs to (this decides response deadlines).

## Build outline (not started)

| Step | Content                                                                                       | Migration           |
| ---- | --------------------------------------------------------------------------------------------- | ------------------- |
| 1    | Confirm operator-only tables hold no end-user ids (read-only query on production)             | None                |
| 2    | `user_erasures` table, `erase_user` function, trigger exception for the two user-keyed tables | One                 |
| 3    | Preconditions check and request/cancel endpoints, behind a switch                             | One (request table) |
| 4    | Processor steps (Privy delete, push, Circle note) with retries                                | None                |
| 5    | Restore replay script                                                                         | None                |
| 6    | Settings screen and the plain-language notice                                                 | None                |

Tests for step 2 run on a database with a synthetic user holding a row in
every table, and assert per table: gone, severed or kept.

## Out of scope

Data export (portability), operator accounts, and changing what is
collected. D-191 item 6 also stands: customer conversations stay out of
training and evaluation.
