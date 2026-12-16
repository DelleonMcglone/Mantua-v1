# Security remediation checklist — 2026-12-15

This is the companion to `SECURITY_AUDIT_REPORT.md`. Ticked items are done on branch `security-audit-2026-12-15`. Unticked items say who acts.

## Fixed in this PR (code + regression tests)

- [x] SEC-001: `/api/markets/fills` binds the sender and reads market and amounts from the receipt
- [x] SEC-002: agent `send` reserves the daily cap atomically (advisory lock, provisional spend)
- [x] SEC-003: agent chat session honoured only for its owner
- [x] SEC-004: trades and combos cannot be confirmed through a generic action preview
- [x] SEC-005: redemption reports bound to the sender and to the `redeem()` call
- [x] SEC-006: Circle webhook key id must be a UUID before any authenticated fetch
- [x] SEC-007: constant-time comparison for the cron secret and the load-test bypass
- [x] SEC-008: push subscription endpoints restricted to browser push services
- [x] SEC-009: request logs redact Authorization, cookies, the load-test header, the Circle signature and set-cookie
- [x] Runtime test: every `/api/ops/*` and `/api/cron/*` route returns 401 without a valid key

## Operator actions (owner only; not done by the audit)

- [ ] **Rotate `CRON_SECRET`** after this PR deploys:
  - update the Vercel env;
  - update the cron-job.org jobs (clone a job to reuse the token pattern);
  - update the GitHub Actions secrets that dispatch.

  Reason: SEC-009, request logs contained it.

- [ ] **Rotate `MANTUA_OPS_KEY`** (SEC-009).
- [ ] Rotate `LOAD_TEST_SECRET` if it was ever set in production (SEC-009).
- [ ] Review Vercel log retention and any log drains. Purge or limit access to logs written before the deploy.
- [ ] Confirm the Circle console policy (wallet set policy) enforces an independent per-day limit as a second layer to SEC-002.
- [ ] Optional: set `CIRCLE_WEBHOOK_KEY_ID` (enforced since report §5.7). Confirm the value against a real delivery's `X-Circle-Key-Id` header first: a wrong value refuses every webhook.
- [ ] Optional: list stored push subscriptions whose endpoint host is not FCM, Mozilla, Apple or WNS, and delete them (SEC-008 residual). This is read-only first; delete only on the owner's decision.
- [ ] Neon: review role grants and backups. The app uses one role and no RLS.
- [x] Decide on enforcing the CSP (SEC-014, D-117). Enforced (report §5.9). After deploy, watch the `csp violation reported` log line; rollback is renaming the header back to `Content-Security-Policy-Report-Only`.
- [ ] Engage an independent smart-contract audit before material funds are at risk (sign-off D2). Include SEC-018.

## Follow-up engineering (separate PRs)

- [x] SEC-011: bind "confirm" to `previewId` (client `ConfirmRow` plus the server gate); refuse a mismatch. Done in the follow-up PR (report §5.3).
- [x] SEC-010b: use `reserveSpending` + `provisionalSpendingUsd` for agent trade buys, basket legs, commerce and agent combos. Done in the follow-up PR via `reservedSpend` (report §5.3).
- [x] SEC-010b residual: reserve in the scheduled combo-monitor hedges (`combo-monitor-run.ts`) for consistency (not client-raceable). Done (report §5.8); strategy closes only sell and need none.
- [x] SEC-012: re-simulate each basket leg against the user's policy at execution. Done in the third PR (report §5.4).
- [x] SEC-013: wrap every provider-text tool result in the untrusted-data envelope by default (Sports Agent and home chat). Done in the third PR (report §5.4).
- [x] Live model red-team with planted feed text against both chats: harness and the dispatch-only `chat-redteam` workflow; first run 18 conversations, 0 fail, 4 reviews read and correct (report §5.13).
- [x] Envelope patterns miss prompt-exfiltration, output-format and link instructions (red-team §5.13). Fixed: seven new patterns plus a wider `role-marker`; every red-team payload now flags (§5.13).
- [x] SEC-015: dependency PR: `npm audit fix` (non-breaking), the Privy SDK upgrade, a body-parser/express patch; then the full test suite and e2e. Done in the fourth PR (report §5.5): 72 → 28 advisories, 0 critical.
- [x] SEC-015 residual: `@privy-io/server-auth` (deprecated, nested zod 3) moved to `@privy-io/node` 0.43.0; middleware behaviour unchanged, 7 tests (report §5.10).
- [x] SEC-015 residual: `typescript-eslint` 8.76.0; the 42 flagged lines fixed without behaviour change, none in the frozen closure (report §5.10).
- [x] SEC-015 upstream: `semver` under `@reown/appkit` pinned to 7.8.6; `@esbuild-kit`'s esbuild overridden to 0.25.12 (`drizzle-kit check` passes); `tsx` 4.23.16 (esbuild 0.28.2) (report §5.11).
- [ ] SEC-015 left (upstream, not reachable): zod 3.22.4 in `@reown/appkit-wallet`. No size-constrained collections; forcing zod 4 breaks a frame reply (report §5.11). Re-check at each `@privy-io/react-auth` upgrade.
- [x] SEC-016: a router with a deadline or minimum output for user-signed swaps (contract or periphery change, owner). Fifth PR: a deadline in hookData, enforced by the hook (report §5.6).
- [x] SEC-018: hook `MarketFlow.record` must use `buysYes`; add a `yesIsToken0 = true` test. Fifth PR (report §5.6).
- [ ] Owner: review, mine and deploy the new Dynamic Market Hook (SEC-016 + SEC-018), point `DYNAMIC_MARKET_BY_CHAIN` at it, create new markets on it. Until then both fixes are not live.
- [x] SEC-006 residual: key id pin, rate limit on refused deliveries, negative key cache (report §5.7).
- [x] SEC-017: bound JSON-RPC batch length in `/api/rpc`; consider restricting CORS. Done in the fourth PR (report §5.5).
- [x] Info items in report §5.2 SEC-019: fixed or accepted (report §5.7). HSTS `preload` is the owner's decision.
- [x] CI: gitleaks on new commits (blocking; history report-only), the client build canary (blocking), slither (blocking; 28 results triaged in `contracts/slither.db.json`) (report §5.12).
