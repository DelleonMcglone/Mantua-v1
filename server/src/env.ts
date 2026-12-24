import { z } from "zod";
import { rpcProviderIssues } from "./lib/rpc-config.ts";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Task 082 — the calibrated DISPLAY probability (log-odds shrinkage toward
   *  the market, weight w in [0, 1]). Unset = disabled: `calibratedHomeBps`
   *  stays null. Never feeds trading; trade-fair stays the independent number. */
  CALIBRATED_FORECAST_WEIGHT: z
    .string()
    .regex(/^(0(\.\d+)?|1(\.0+)?)$/)
    .optional(),
  /** Task 085 — the team-strength candidate models. Unset/"0" = off (the
   *  default): nothing is computed in the request path. "1" is reserved for
   *  shadow mode once the candidate's inputs are ingested; it never changes
   *  the independent probability, pricing or trading. */
  TEAM_STRENGTH_MODEL_ENABLED: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** Beta iteration 5 (owner, 2026-12-07) — the Mantua score. "1": NFL
   *  analyses and GET /api/markets/scores show the quarterback-aware model's
   *  stored forecast as Mantua's probability and its gap to the market price
   *  as the edge (lib/lifecycle/score-model.ts). Unset/"0" = off: the
   *  production slot's answer is shown, as before. Display only: it never
   *  promotes a model, lifts the kill switch or approves a trading signal.
   *  The hourly job needs the same switch as a repository variable. */
  MANTUA_SCORE: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** Homepage and agent UX spec, P2 — anonymous usage counts for the Ask
   *  Mantua assistant and the home cards (`usage_events`). "1": the public
   *  `POST /api/usage` stores each event (a name from a fixed list, phone
   *  or desktop, an optional elapsed time; never a user, wallet, IP or
   *  conversation text). Unset/"0" = off (the default): events are
   *  accepted and dropped. The owner's switch. */
  USAGE_EVENTS: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** D-183 — which schedule leagues open real markets. Unset or empty =
   *  off (the default): no market is created on any of them. A comma list
   *  of league ids ("nba,epl") opens those; "all" opens every one. Each
   *  market seeds its pool with MARKET_SEED_USDC of the operator's money,
   *  so this is the owner's switch. Settlement does not read it: a market
   *  that exists settles either way. */
  SCHEDULE_MARKET_LEAGUES: z.string().max(400).optional(),
  /** D-183 — the most new schedule-league markets one creation pass may
   *  open, soonest games first; the rest wait for the next pass. Bounds
   *  both the pass's running time and how fast seed float goes out. */
  SCHEDULE_MARKETS_PER_RUN: z.coerce.number().int().min(1).max(200).default(24),
  /** Owner's switch (2026-12-15): "1" records the schedule leagues' Elo
   *  forecasts in shadow (lib/forecast/schedule-elo) at each game's 24 h
   *  and 1 h checkpoints, from the schedule sync's live pass. Shadow rows
   *  are evaluation only (D-163): never shown, never traded on. */
  SCHEDULE_SHADOW_MODELS: z.enum(["0", "1"]).default("0"),
  /** Track D4 — owner's switch. "1": an ingest or settlement read from a source the
   *  data-source registry does not allow for that use is refused (lib/data-sources/use-check.ts).
   *  Default "0" logs the refusal and carries on. Both NFL providers are cleared since D-185. */
  DATA_USE_ENFORCE: z.enum(["0", "1"]).default("0"),
  /** Task 100 (D-139, D-140) — the Polymarket evaluation ledger, proof of
   *  concept. "1": the live tick reads the venue's public game-winner quote
   *  at the 24 h and 1 h checkpoints into `venue_observations`, internal
   *  only. Unset/"0" = off (the default) and the clean stop: no venue
   *  request is made. Never prices, never trades, never served. */
  POLYMARKET_OBSERVATIONS_ENABLED: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** Task 012 (D-164) — the live venue feed (`npm run venue-data:run`).
   *  "1": read Polymarket's public NFL game contracts, books and stream into
   *  the venue-data tables, operator-only. Unset/"0" = off (the default) and
   *  the clean stop: the runner makes no venue request. Never trades. */
  VENUE_DATA_ENABLED: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** Capability plan, A1 — the owner's four capability switches, read through
   *  lib/capabilities.ts. Unset/"0" = off (the default): behaviour is exactly
   *  as without the capability. "operator" = the operator pages only; "users"
   *  also opens the existing user pages, a second deliberate step. Each is
   *  independent; none enables trading, a venue, a model or another switch.
   *  Simulated routing and the assistant's new loop have no user value. As
   *  with the other switches, any other value stops the server at boot. */
  MARKET_INTEL: z.enum(["0", "operator", "users"]).optional(),
  PORTFOLIO_INTEL: z.enum(["0", "operator", "users"]).optional(),
  EXEC_SIM_ROUTING: z.enum(["0", "operator"]).optional(),
  AGENT_INFRA: z.enum(["0", "operator"]).optional(),
  /** Venue-gap recorder (`npm run venue-gap:record`, owner sign-off
   *  2026-12-07). "1": record Polymarket's NFL books, and Kalshi's when its
   *  gate opens, for every game from kickoff − 48 h, operator-only, into the
   *  venue-data tables. Unset/"0" = off (the default) and the clean stop. */
  VENUE_GAP_RECORDING: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** The owner's key to the recorder's Kalshi side. "1" is not enough on its
   *  own: Kalshi's written authorization must also be recorded in
   *  `docs/venues/kalshi-authorization.json` (D-164 item 4,
   *  `lib/venue-data/kalshi/gate.ts`). Unset/"0" = Kalshi off. */
  KALSHI_RECORDING: z.union([z.literal("0"), z.literal("1")]).optional(),
  PORT: z.coerce.number().int().positive().default(3001),
  /** Task 001 (D-152) — The Odds API key for the historical odds feed.
   *  Optional: unset, the odds commands refuse to run and nothing else
   *  changes. Never logged, never in an error. */
  ODDS_API_KEY: z.string().min(1).optional(),
  /** Provider regions, comma-separated. `us_ex` (exchanges) is never allowed (D-139). */
  ODDS_API_REGIONS: z
    .string()
    .regex(/^[a-z0-9_]+(,[a-z0-9_]+)*$/)
    .refine((v) => !v.split(",").includes("us_ex"), "us_ex is not allowed")
    .default("us,eu"),
  /** Market keys, comma-separated. */
  ODDS_API_MARKETS: z
    .string()
    .regex(/^[a-z0-9_]+(,[a-z0-9_]+)*$/)
    .default("h2h,spreads,totals"),
  /** The backfill stops when the provider reports this many credits left. */
  ODDS_API_CREDIT_FLOOR: z.coerce.number().int().min(0).default(1000),
  DATABASE_URL: z.url(),

  PRIVY_APP_ID: z.string().min(1),
  PRIVY_APP_SECRET: z.string().min(1),

  /** Network gate. Mantua runs on Arc Mainnet — defaults to `mainnet`;
   *  the `testnet` option is retained for the shared IS_MAINNET guard. */
  MANTUA_NETWORK: z.enum(["mainnet", "testnet"]).default("mainnet"),

  /** Arc Mainnet RPC URL — used by all server-side viem reads and the
   *  wallet-side proxy. Phase 7 / R-006: production MUST point this at a
   *  dedicated endpoint (Alchemy / QuickNode / paid dRPC …); a public,
   *  rate-limited host fails the production boot (`rpcProviderIssues` in
   *  lib/rpc-client.ts). The default is a dev convenience only. */
  ARC_RPC_URL: z.url().default("https://rpc.mainnet.arc.io"),
  /** Additional DEDICATED endpoints, comma-separated, tried in order after
   *  the primary (viem `fallback`). Public hosts here are a config error. */
  ARC_RPC_FALLBACK_URLS: z.string().min(1).optional(),
  /** Append the public hosts as a last-resort backstop. Unset → on outside
   *  production, off in production. `1` in production fails the boot. */
  ARC_RPC_PUBLIC_FALLBACK: z.union([z.literal("0"), z.literal("1")]).optional(),
  /** Cutover-window escape hatch (R-006): lets production boot on a public
   *  Arc primary while the dedicated key is provisioned. Logged loudly on
   *  every boot; unset it the moment ARC_RPC_URL is a dedicated endpoint. */
  RPC_ALLOW_PUBLIC_PRIMARY: z.union([z.literal("0"), z.literal("1")]).optional(),

  // ── Postgres pool (Phase 7 / R-002) — per lambda instance ────────────
  /** Connections per instance. Small on purpose: the real ceiling is this
   *  × live instances against the pooler. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  /** Max wait for a pool slot before failing the query (ms). */
  DATABASE_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).default(5_000),
  /** Max runtime for one statement (ms) — a runaway query fails, never
   *  holds the lambda to its 300 s ceiling. */
  DATABASE_QUERY_TIMEOUT_MS: z.coerce.number().int().min(100).default(15_000),

  // ── Circle credentials ───────────────────────────────────────────────
  // Provisioned by hand in the Circle Developer Console — see
  // docs/tasks/018-circle-credentials.md for the runbook. Never hardcode
  // these; the entity secret is full custody of every agent wallet.
  //
  // All optional so the server boots without them (agent routes 503);
  // `circleCredentialIssues()` below upgrades the important ones to hard
  // failures in production.

  /** Console API key, `PREFIX:ID:SECRET`. `LIVE_API_KEY:…` for mainnet;
   *  a `TEST_API_KEY:…` here means the agent is pointed at testnet. */
  CIRCLE_API_KEY: z
    .string()
    .min(1)
    // Deliberately NOT shape-validated. The SDK accepts any string and
    // Circle is the only authority on what a valid key looks like; a strict
    // regex here would brick the boot if Circle ever changes the format.
    // We only reject whitespace, which is always a paste error. The
    // 3-part shape is surfaced as advice by `circle:preflight`.
    .refine((v) => !/\s/.test(v), "must not contain whitespace — check for a broken paste")
    .optional(),
  /** Registered 32-byte entity secret, hex (64 chars). Generated and
   *  registered by the operator; Circle never stores it in plain text and
   *  neither do we. Losing it without the recovery file is unrecoverable. */
  CIRCLE_ENTITY_SECRET: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, "expected 64 hex chars (32 bytes)")
    .optional(),
  /** D-192.2 / review F-18 — the seeder's own Circle entity. Set both or
   *  neither. When set, the seeder's calls use this credential and the
   *  shared pair above no longer reaches the seeder wallet. */
  CIRCLE_SEEDER_API_KEY: z
    .string()
    .min(1)
    .refine((v) => !/\s/.test(v), "must not contain whitespace — check for a broken paste")
    .optional(),
  CIRCLE_SEEDER_ENTITY_SECRET: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, "expected 64 hex chars (32 bytes)")
    .optional(),
  /** D-192.2 / review F-18 — the settlement signer's own Circle entity. */
  CIRCLE_RESOLUTION_API_KEY: z
    .string()
    .min(1)
    .refine((v) => !/\s/.test(v), "must not contain whitespace — check for a broken paste")
    .optional(),
  CIRCLE_RESOLUTION_ENTITY_SECRET: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, "expected 64 hex chars (32 bytes)")
    .optional(),
  /** The wallet set agent wallets are provisioned into. Pin this: an unset
   *  value makes every serverless cold start mint a NEW wallet set, outside
   *  whatever Gas Station policy is bound to the intended one. */
  CIRCLE_WALLET_SET_ID: z.uuid().optional(),

  /** Gas Station (paymaster) policy id, from Console → Gas Station. Circle
   *  sponsors DCW SCA transactions automatically from the policy that is
   *  ACTIVE and default for the chain — the DCW transaction API has no
   *  sponsorship argument — so consuming this id means: stamping it onto
   *  every transaction as Circle's refId (sponsorship.ts), refusing an
   *  unsponsored create in production, and asserting here (UUID shape) that
   *  a configured value is well-formed. Its ABSENCE only warns at boot
   *  (circleDegradations) — the agent is refused at transaction time, which
   *  is the guard that matters, and the read surface stays up. */
  CIRCLE_GAS_STATION_POLICY_ID: z.uuid().optional(),

  /** Local-testing only: point the Circle SDK at a stub server (for
   *  preflight evidence or fixtures). Never set this in production — the
   *  override redirects ALL Circle traffic. */
  CIRCLE_API_BASE_URL: z.url().optional(),
  /** Circle SCA version pinned at wallet creation. Circle's platform default
   *  moves to `circle_6900_singleowner_v4` on 2026-09-14 (new address
   *  derivation, EntryPoint v0.7). Mantua's gateway spends default to "the
   *  agent's own address" on the destination chain, which only holds if a
   *  wallet created later on another chain derives the SAME address — so
   *  creation pins the version explicitly instead of inheriting the
   *  platform default. Keep v3 for the existing wallet set; move to v4 only
   *  with a fresh wallet set. Runbook §11. */
  CIRCLE_SCA_CORE: z
    .string()
    .regex(/^circle_6900_singleowner_v\d+$/, "expected circle_6900_singleowner_vN")
    .default("circle_6900_singleowner_v3"),

  /** Webhook signature key id for Circle transaction notifications. Circle
   *  recommends webhooks over polling for terminal transaction state; absent
   *  → the poller stays the only completion signal. */
  CIRCLE_WEBHOOK_KEY_ID: z.string().min(1).optional(),

  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),

  /** ElevenLabs key for Scribe v2 Realtime speech-to-text (task 069,
   *  V-001). Server-only: it is exchanged for short-lived single-use
   *  tokens at POST /api/voice/token and never reaches the browser.
   *  Absent → that route answers 503, the microphone is not offered, and
   *  the command interface stays text-only (V-010). */
  ELEVENLABS_API_KEY: z
    .string()
    .min(1)
    .refine((v) => !/\s/.test(v), "must not contain whitespace — check for a broken paste")
    .optional(),

  /** Resend API key for the waitlist confirmation email (owner,
   *  2026-10-04), sent from hello@mantua.ai. Absent → signups are saved
   *  and no email goes out. */
  RESEND_API_KEY: z
    .string()
    .min(1)
    .refine((v) => !/\s/.test(v), "must not contain whitespace — check for a broken paste")
    .optional(),

  /** The mailbox the waitlist confirmation is from and replies go to
   *  (default: the founder's, lib/waitlist/confirmation.ts). */
  WAITLIST_SENDER_EMAIL: z.email().optional(),

  /** The private-beta access code on the landing page (owner, 2026-11-26).
   *  Checked only on the server (POST /api/beta-access), so it never ships
   *  in the client bundle. A soft gate, not security: it keeps casual
   *  visitors out of the app, nothing more. Changing it signs every browser
   *  out of the beta (the cookie is derived from it). */
  BETA_ACCESS_CODE: z.string().trim().min(4).max(64).default("100326"),

  // ── Task 070 (Phase 13) — the public agent page and support ─────────
  /** The app's public origin, for the /agents/<handle> link. */
  PUBLIC_APP_URL: z.url().default("https://mantua.ai"),
  /** Task 072 (Phase 16, CB-010) — platform combo limits, applied to every
   *  user on top of their own policy block. Legs per ticket (≤ 8), the
   *  largest ticket in USDC, how many distinct combo markets the operator
   *  will seed and keep open at once (each one costs COMBO_SEED_USDC of
   *  working float, like MARKET_SEED_USDC for a game market). */
  COMBO_MAX_LEGS: z.coerce.number().int().min(2).max(8).default(6),
  COMBO_MAX_STAKE_USDC: z.coerce.number().positive().max(100_000).default(1_000),
  COMBO_MAX_OPEN_MARKETS: z.coerce.number().int().min(0).max(10_000).default(50),
  COMBO_SEED_USDC: z.coerce.number().int().min(0).max(50_000_000).default(10_000_000),
  /** AE-010 — where an escalation is POSTed (a Slack/Discord/incoming
   *  webhook). Absent → the ticket row and the log line are the signal. */
  SUPPORT_ESCALATION_WEBHOOK_URL: z.url().optional(),

  /** Task 071 (Phase 15, MX-004) — Web Push application keys (RFC 8292
   *  VAPID), base64url: the raw 65-byte P-256 public point and the 32-byte
   *  private scalar, plus the contact the push services may use about a
   *  misbehaving sender. Mint a pair with
   *  `npm run push:generate-keys -w @mantua/server`. Absent → push is off:
   *  the subscribe route answers 503, the client never asks for
   *  notification permission, and nothing is ever sent. */
  VAPID_PUBLIC_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{87}$/, "must be the base64url 65-byte P-256 public key")
    .optional(),
  VAPID_PRIVATE_KEY: z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/, "must be the base64url 32-byte private scalar")
    .optional(),
  VAPID_SUBJECT: z
    .string()
    .regex(/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/, "must be a mailto: or https: contact")
    .optional(),

  MANTUA_KILL_SWITCH: z
    .union([z.literal("0"), z.literal("1")])
    .default("0")
    .transform((v) => v === "1"),
  /** Per-market liquidity seed budget, in USDC units (6dp; 1000000 =
   *  1 USDC). The signer splits into a YES/NO set and LPs the YES/USDC
   *  pool full-range so new markets are tradeable at the opening odds;
   *  actual spend per market lands at ~1–1.4× this figure depending on
   *  the opening price. 0 disables seeding. At 1 USDC a ~$0.50 bet
   *  already exhausted the book, so 2 USDC is the floor for a usable
   *  market; the sweep tops thin pools up to the current target
   *  on every tick, so raising this deepens existing pools too. The
   *  settled-market sweeper (reclaimSettledMarkets) recycles each day's
   *  seed capital back to the signer, so this is working FLOAT (~1–2 days
   *  of slates outstanding), not daily burn. */
  MARKET_SEED_USDC: z.coerce.number().int().min(0).max(50_000_000).default(10_000_000),

  /** B9-007 — strategies-only global kill: every armed hedging strategy
   *  disarms on the next engine tick and nothing new fires. Narrower than
   *  MANTUA_KILL_SWITCH (which blocks all writes app-wide). */
  /** Phase 8 / A-028 — the agent's trading mode, a server setting the model
   *  cannot move: disabled | simulation | user_testing (default, "Always
   *  Ask") | autonomous (future; also needs the user's policy). */
  AGENT_MODE: z
    .enum(["disabled", "simulation", "user_testing", "autonomous"])
    .default("user_testing"),
  STRATEGIES_KILL_SWITCH: z
    .union([z.literal("0"), z.literal("1")])
    .default("0")
    .transform((v) => v === "1"),
  /** Task 074 — the operator key behind `/api/ops/*` (institution onboarding).
   *  Sent as `Authorization: Bearer <key>`; absent → those routes are 503. */
  MANTUA_OPS_KEY: z.string().min(16).optional(),

  /** Track A1 — the key behind the settlement-changing resolution routes
   *  (`POST /api/ops/resolution/hold|release|override`). Kept apart from
   *  CRON_SECRET, which third-party schedulers hold. Absent, or equal to
   *  CRON_SECRET → those routes are 503. */
  RESOLUTION_OPS_KEY: z.string().min(32).optional(),
  /** Review F-11 — the owner's PUBLIC address whose offline signature every
   *  settlement override needs, on top of RESOLUTION_OPS_KEY. The private
   *  key is never in the server. Unset → overrides are closed (503). */
  OVERRIDE_OWNER_ADDRESS: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .optional(),
  /** Minutes between proposing an override and executing it (min 10). */
  OVERRIDE_REVIEW_DELAY_MINUTES: z.coerce.number().int().min(10).max(10_080).default(30),
  /** Hours an approved override stays usable after its delay. */
  OVERRIDE_AUTH_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),

  /** D-187 — the Circle developer-controlled wallet that signs settlement
   *  (freeze / resolve / voidMarket on the Resolver). Both set → settlement
   *  goes through Circle and never through MARKET_SIGNER_PRIVATE_KEY; it
   *  refuses until `Resolver.signer()` is this address (the owner's
   *  setSigner). Either unset → the raw-key path, as before D-187. */
  RESOLUTION_SIGNER_WALLET_ID: z.uuid().optional(),
  /** Key separation (owner, 2026-12-16). The MarketStateRegistry keeper's
   *  own key (writes the three keeper fields only). Unset → the raw
   *  MARKET_SIGNER key, as before. Vercel sensitive. */
  /** D-189 — seeder capital engine. SEEDER_LIVE=1 is the owner's activation
   *  switch: unset, no capital is ever committed, whatever else is set.
   *  SEEDER_CAPITAL_PAUSED=1 is the deploy-time emergency pause (the DB
   *  pause, `seeder:capital-pause`, needs no deploy). Limits are USDC
   *  amounts ("100", "2.5"); unset → the engine's conservative defaults. */
  SEEDER_LIVE: z.enum(["0", "1"]).optional(),
  /** D-191 addendum item 7 — the missed-backup alert. 1 = page when no
   *  database backup has been recorded for 26 hours. Unset or 0 = not
   *  checked, which is right while the backup itself is off (DB_BACKUP). */
  DB_BACKUP_MONITOR: z.enum(["0", "1"]).optional(),
  SEEDER_CAPITAL_PAUSED: z.enum(["0", "1"]).optional(),
  SEEDER_MIN_RESERVE_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_DAILY_DEPLOY_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_MAX_EXPOSURE_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_LOW_BALANCE_ALERT_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_MAX_ACTIVE_MARKETS: z.string().regex(/^\d+$/).optional(),
  /** Review F-10 — per-allocation limits inside the global ones. Standard
   *  (game markets) defaults to the global limits; combo defaults to 0
   *  (no real combo liquidity in the pilot). */
  SEEDER_STANDARD_MAX_ACTIVE_MARKETS: z.string().regex(/^\d+$/).optional(),
  SEEDER_STANDARD_DAILY_DEPLOY_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_STANDARD_MAX_EXPOSURE_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_COMBO_MAX_ACTIVE_MARKETS: z.string().regex(/^\d+$/).optional(),
  SEEDER_COMBO_DAILY_DEPLOY_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_COMBO_MAX_EXPOSURE_USDC: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .optional(),
  SEEDER_GAS_COOLDOWN_MINUTES: z.string().regex(/^\d+$/).optional(),
  /** JSON: league weights and event/demand bonuses (policy.ts PriorityConfig). */
  SEEDER_PRIORITY: z.string().max(2000).optional(),
  KEEPER_PRIVATE_KEY: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/)
    .optional(),
  /** The Circle wallet that creates, registers, seeds, rebands and
   *  reclaims markets and holds the operating USDC; it must be the
   *  MarketStateRegistry operator. Both set → those paths go through
   *  Circle; either unset → the raw MARKET_SIGNER key, as before. */
  SEEDER_WALLET_ID: z.uuid().optional(),
  SEEDER_ADDRESS: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .optional(),
  RESOLUTION_SIGNER_ADDRESS: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .optional(),

  /** Shared secret guarding the auto-rebalance cron endpoint. Vercel Cron sends
   *  it as `Authorization: Bearer <CRON_SECRET>`; an external scheduler can use
   *  the same header. Absent → the endpoint is disabled (503). */
  CRON_SECRET: z.string().min(1).optional(),
  /** Phase 7 / R-008 — requests carrying `x-mantua-load-test: <this>` skip
   *  the per-IP limiters so a load test from one machine can drive
   *  game-time traffic. Unset → no bypass exists. Rotate after each run. */
  LOAD_TEST_SECRET: z.string().min(16).optional(),

  // ── Shared rate-limit store (C-021) ─────────────────────────────────
  // Upstash Redis REST credentials. With both set, every express-rate-limit
  // counter lives in Redis — shared across lambda instances and immune to
  // recycles. With neither set, limiters fall back to per-instance memory
  // (effective limits multiply by active instances). Provisioning steps:
  // docs/ops/incident-runbook.md §6.
  UPSTASH_REDIS_REST_URL: z.url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),

  /** Social posts in the analysis (owner, 2026-11-29). The X API bearer
   *  token (pay per use; the owner buys the credits). Unset = X not read. */
  X_API_BEARER_TOKEN: z.string().min(20).optional(),
  /** Reddit Data API app credentials and the User-Agent Reddit asks for
   *  (`web:<app id>:<version> (by /u/<username>)`). All three or none; needs
   *  Reddit's approval for commercial use first. Unset = Reddit not read. */
  REDDIT_CLIENT_ID: z.string().min(5).optional(),
  REDDIT_CLIENT_SECRET: z.string().min(10).optional(),
  REDDIT_USER_AGENT: z.string().min(10).optional(),

  // ── Sports data provider (S-001/S-003, D-102) ────────────────────────
  /** Sportradar API key (Console master key, `x-api-key` header auth).
   *  Optional: absent → the licensed adapter is unavailable and the sports
   *  layer falls back to the ESPN prototyping adapter (espn.ts). The key
   *  itself comes from the operator's Sportradar account; contract signature
   *  is operator-side work tracked in D-102. */
  SPORTRADAR_API_KEY: z
    .string()
    .min(1)
    // Like CIRCLE_API_KEY: no shape guess beyond "no whitespace" — Sportradar
    // has changed key lengths before (24 → 40 chars) and is the only
    // authority on the format.
    .refine((v) => !/\s/.test(v), "must not contain whitespace — check for a broken paste")
    .optional(),
  /** Sportradar access level — the URL path segment AND the politeness
   *  profile. `trial` keys are hard-limited to 1 QPS / 1,000 calls per
   *  rolling 30 days, so the adapter stretches its TTLs accordingly. */
  SPORTRADAR_ENV: z.enum(["trial", "production"]).default("trial"),

  /** Pyth Hermes base URL — primary off-chain price source (DefiLlama is the
   *  fallback). Override to point at a self-hosted Hermes; feature is always-on
   *  with graceful fallback, so no separate enable flag. */
  PYTH_HERMES_URL: z.url().default("https://hermes.pyth.network"),

  /** ERC-8183 AgenticCommerce job/escrow contract (the proxy). Agent-to-agent
   *  commerce tools (create/fund/settle jobs with USDC escrow) execute against
   *  it from the agent's Circle wallet. Arc Mainnet deploy is ready but
   *  audit-gated — deploy/agentic-commerce/README.md; absent → commerce tools
   *  are disabled. */
  AGENTIC_COMMERCE_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .optional(),

  /** Legacy v4 hook addresses. Never deployed on Arc; unset means
   *  "no hook". */
  STABLE_PROTECTION_HOOK_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .transform((v) => v as `0x${string}`)
    .optional(),
  DYNAMIC_FEE_HOOK_ADDRESS: z
    .string()
    .regex(/^0x[a-fA-F0-9]{40}$/)
    .transform((v) => v as `0x${string}`)
    .optional(),

  /** Owner EOA private key for the Stable Protection hook's peg-reference admin.
   *  The peg-sync keeper signs `setPegReference` (EUR/USD) with it. Absent →
   *  the keeper is disabled (503). Moves no user funds; only sets the FX
   *  reference. Fund this address with USDC — Arc's gas token. */
  MANTUA_ADMIN_PRIVATE_KEY: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/)
    .optional(),

  /** D-104 — mandatory dispute window: the delay, in seconds, between the
   *  moment an outcome passes the S-025 criteria gate and the on-chain
   *  resolve submission. During the window an operator can hold or dispute;
   *  only an unheld, still-VERIFIED outcome submits once it elapses. 0 is
   *  allowed for tests/dev (the first pass then opens-and-submits in one
   *  sweep) but is flagged as a deploy hazard in production by
   *  `resolutionDisputeWindowIssues` below. Voids are exempt (B4-005:
   *  returning collateral cannot pick a wrong winner). */
  RESOLUTION_DISPUTE_WINDOW_SECONDS: z.coerce.number().int().min(0).default(900),

  /** Settlement signer — the Resolver contract's authorised `signer` key
   *  (B4). Signs market creation (`createMarketIfAbsent`), freeze sweeps,
   *  and resolve/void submissions. Absent → market creation is skipped and
   *  /api/cron/resolution stays a 503 dry run. Holds no user funds; fund
   *  with USDC — Arc's gas token. */
  MARKET_SIGNER_PRIVATE_KEY: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/)
    .optional(),
});

export type Env = z.infer<typeof schema>;

/**
 * Treat blank `.env` values (`KEY=`) as unset. Zod's `.optional()`
 * accepts `undefined` but not `""`, so a stray empty line failed
 * validation for optional address fields and crashed the
 * server on boot.
 */
function blankEnvToUndefined(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    out[key] = typeof value === "string" && value.trim() === "" ? undefined : value;
  }
  return out;
}

/**
 * Cross-field checks on the Circle credential set that zod can't express
 * per-field. Returns human-readable problems; empty means the set is
 * coherent. Exported for the preflight script (`npm run circle:preflight`).
 *
 * The shape of the rule matters: Circle stays entirely optional (the server
 * must boot without it and 503 the agent routes), but once it IS configured
 * in production the half-configured states below are deploy hazards rather
 * than degradations, so they fail the boot instead of warning into a log
 * nobody reads.
 */
/**
 * D-192.2 / review F-18 — one Circle credential per role. Fatal in
 * production: half a role pair, or one entity secret (or API key) used by
 * two roles, would look isolated while being shared.
 */
export function circleRoleCredentialIssues(e: Env): string[] {
  const issues: string[] = [];
  const roles = [
    ["CIRCLE_SEEDER", e.CIRCLE_SEEDER_API_KEY, e.CIRCLE_SEEDER_ENTITY_SECRET],
    ["CIRCLE_RESOLUTION", e.CIRCLE_RESOLUTION_API_KEY, e.CIRCLE_RESOLUTION_ENTITY_SECRET],
  ] as const;
  for (const [name, key, secret] of roles) {
    if (Boolean(key) !== Boolean(secret)) {
      issues.push(`${name}_API_KEY and ${name}_ENTITY_SECRET must be set together.`);
    }
  }
  const pairs = [["CIRCLE", e.CIRCLE_API_KEY, e.CIRCLE_ENTITY_SECRET], ...roles] as const;
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const [a, aKey, aSecret] = pairs[i];
      const [b, bKey, bSecret] = pairs[j];
      if (aSecret && bSecret && aSecret.toLowerCase() === bSecret.toLowerCase()) {
        issues.push(
          `${a}_ENTITY_SECRET and ${b}_ENTITY_SECRET are the same value: the roles would share one Circle entity (review F-18).`,
        );
      }
      if (aKey && bKey && aKey === bKey) {
        issues.push(`${a}_API_KEY and ${b}_API_KEY are the same value (review F-18).`);
      }
    }
  }
  return issues;
}

export function circleCredentialIssues(e: Env): string[] {
  const configured = Boolean(e.CIRCLE_API_KEY && e.CIRCLE_ENTITY_SECRET);
  if (!configured) {
    // Half a credential pair is always a mistake, even outside production.
    if (e.CIRCLE_API_KEY || e.CIRCLE_ENTITY_SECRET) {
      return [
        "CIRCLE_API_KEY and CIRCLE_ENTITY_SECRET must be set together — one without the other leaves every agent route disabled.",
      ];
    }
    return [];
  }

  const issues: string[] = [];
  if (!e.CIRCLE_WALLET_SET_ID) {
    issues.push(
      "CIRCLE_WALLET_SET_ID is unset: each cold start would mint a NEW wallet set, scattering user wallets outside the Gas Station policy bound to the intended set. Create one, then pin its id.",
    );
  }
  if (/^TEST_API_KEY:/i.test(e.CIRCLE_API_KEY ?? "")) {
    issues.push(
      "CIRCLE_API_KEY is a TEST key — the agent would be operating on testnet while the rest of the app is on Arc Mainnet. Use a LIVE key.",
    );
  }
  return issues;
}

/**
 * Circle settings whose absence DEGRADES the agent without endangering the
 * rest of the platform, so they warn at boot in every environment instead
 * of failing it.
 *
 * Gas Station is the only one today. Without a policy id the agent cannot
 * transact — but that is already enforced where it matters: `sponsorship.ts`
 * throws `SponsorshipNotConfiguredError` in production rather than creating
 * an unsponsored transaction that would die as an opaque timeout. Failing
 * the boot as well took the ENTIRE API down (markets, prices, the analyst,
 * support, the whole read surface) over a setting only the agent needs.
 * Owner decision 2026-09-20, with Circle's console gating Gas Station behind
 * an account-verification step; the runtime refusal is the real guard.
 */
export function circleDegradations(e: Env): string[] {
  if (!e.CIRCLE_API_KEY || !e.CIRCLE_ENTITY_SECRET) return [];
  if (e.CIRCLE_GAS_STATION_POLICY_ID) return [];
  return [
    "CIRCLE_GAS_STATION_POLICY_ID is unset: agent transactions are unsponsored and are REFUSED in production (sponsorship.ts) rather than failing as an opaque timeout. Every other surface — markets, prices, research, support — runs normally. In Console → Gas Station, create a policy for this wallet set on Arc, ACTIVATE it, and make it the default policy for Arc (transactions use only the network's default policy), then record its id.",
  ];
}

/**
 * Cross-field check for the shared rate-limit store (C-021): the Upstash
 * REST URL and token are a pair. Half a pair silently degrades every limiter
 * to per-instance counting — the exact behavior C-021 removes — so like any
 * half-configured deploy hazard (see circleCredentialIssues) it warns in
 * development and fails the production boot.
 */
export function rateLimitStoreIssues(e: Env): string[] {
  if (Boolean(e.UPSTASH_REDIS_REST_URL) === Boolean(e.UPSTASH_REDIS_REST_TOKEN)) return [];
  return [
    "UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be set together — one without the other silently degrades rate limiting to per-instance memory (see docs/ops/incident-runbook.md).",
  ];
}

/**
 * D-104 startup check: a zero dispute window disables a mandatory
 * settlement protection. Fine for tests and local dev (warned), a deploy
 * hazard in production (fails the boot via the shared issues machinery,
 * same posture as circleCredentialIssues).
 */
export function resolutionDisputeWindowIssues(e: Env): string[] {
  if (e.RESOLUTION_DISPUTE_WINDOW_SECONDS > 0) return [];
  return [
    "RESOLUTION_DISPUTE_WINDOW_SECONDS is 0 — the D-104 dispute window is disabled and verified outcomes submit on-chain on the first sweep. Only acceptable for tests/dev; set a positive window (default 900) in production.",
  ];
}

const MARKET_SIGNER_KEY = /^0x[a-fA-F0-9]{64}$/;

/**
 * A malformed `MARKET_SIGNER_PRIVATE_KEY` degrades market operations; it must
 * not take the platform down. 2026-09-23: a bad paste into Vercel failed the
 * schema, `loadEnv` exited, and every route 500'd — the board, scores, and
 * status included — for a key only the market sweep reads. Absent is already
 * a supported state (markets are planned but nothing is signed), so a value
 * that isn't a key is treated as absent, loudly. Surrounding whitespace is
 * the one paste artifact forgiven; anything else (missing 0x, quotes, wrong
 * length) is dropped rather than guessed at — guessing could turn market
 * creation on with a key nobody meant to set. The value is never logged.
 * Exported for tests.
 */
export function dropMalformedSignerKey(raw: Record<string, string | undefined>): {
  env: Record<string, string | undefined>;
  warnings: string[];
} {
  const value = raw["MARKET_SIGNER_PRIVATE_KEY"];
  if (value === undefined) return { env: raw, warnings: [] };
  const trimmed = value.trim();
  if (MARKET_SIGNER_KEY.test(trimmed)) {
    return { env: { ...raw, MARKET_SIGNER_PRIVATE_KEY: trimmed }, warnings: [] };
  }
  return {
    env: { ...raw, MARKET_SIGNER_PRIVATE_KEY: undefined },
    warnings: [
      `MARKET_SIGNER_PRIVATE_KEY is set but is not 0x + 64 hex characters (length ${String(value.length)}) — ` +
        "ignored; market creation and settlement stay off until it is corrected.",
    ],
  };
}

export function loadEnv(): Env {
  const signer = dropMalformedSignerKey(blankEnvToUndefined(process.env));
  for (const w of signer.warnings) console.warn(`Configuration warning: ${w}`);
  const parsed = schema.safeParse(signer.env);
  if (!parsed.success) {
    console.error("Invalid environment configuration:");
    console.error(z.treeifyError(parsed.error));
    process.exit(1);
  }
  const degradations = circleDegradations(parsed.data);
  if (degradations.length > 0) {
    console.warn("Configuration warnings:");
    for (const issue of degradations) console.warn(`  - ${issue}`);
  }
  const issues = [
    ...circleCredentialIssues(parsed.data),
    ...circleRoleCredentialIssues(parsed.data),
    ...rateLimitStoreIssues(parsed.data),
    ...resolutionDisputeWindowIssues(parsed.data),
    ...rpcProviderIssues(parsed.data),
  ];
  if (issues.length > 0) {
    const fatal = parsed.data.NODE_ENV === "production";
    console[fatal ? "error" : "warn"](`Configuration ${fatal ? "errors" : "warnings"}:`);
    for (const issue of issues) console[fatal ? "error" : "warn"](`  - ${issue}`);
    if (fatal) process.exit(1);
  }
  return parsed.data;
}

export const env: Env = loadEnv();
