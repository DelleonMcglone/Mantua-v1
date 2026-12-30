# Mantua v2 — Open Decisions Memo

**Status:** Recommendations, not commitments. Mark each `✅ ACCEPTED` or `❌ REJECTED` (with note) once reviewed. Decisions block downstream phases — see `Blocks` column in the v2 task list.

**Convention:** Every decision below has a TL;DR recommendation, the reasoning, the alternatives considered, and (where relevant) what external input we'd need (legal, audit firm, etc.) before locking it in.

---

## Summary table

| ID    | Decision                                                                                                                   | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Confidence                                                  | Needs external input?                                                                                    |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| D-002 | Promote DynamicFee / RWAGate / ALO hooks                                                                                   | Stable Protection only at v2 launch; DynamicFee in v2.1; RWAGate/ALO deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | High                                                        | Audit firm (D-003) for DynamicFee                                                                        |
| D-003 | External security audit                                                                                                    | YES — mandatory                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Very high                                                   | Audit firm engagement                                                                                    |
| D-004 | Hosting target                                                                                                             | Vercel (FE) + Railway/Fly.io (BE) + Neon (DB)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | High                                                        | None                                                                                                     |
| D-005 | Privy login methods                                                                                                        | email + Google + Apple + passkey + external wallet (skip SMS)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | High                                                        | None                                                                                                     |
| D-006 | Embedded wallet auto-create                                                                                                | `users-without-wallets`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | High                                                        | None                                                                                                     |
| D-007 | WalletConnect                                                                                                              | YES — enable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | High                                                        | None                                                                                                     |
| D-008 | Privy wallet vs separate CDP agent wallet                                                                                  | Separate CDP wallet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | High                                                        | None                                                                                                     |
| D-009 | Per-wallet daily spending cap                                                                                              | YES — keep, $500 default, tiered raise                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | High                                                        | None                                                                                                     |
| D-010 | Mantua fee rate                                                                                                            | Flat 10 bps; tighten `MAX_FEE_BPS` from 50 → 25                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Medium                                                      | None (legal weighs on D-012)                                                                             |
| D-011 | Fee recipient                                                                                                              | Safe multisig, 2-of-3 minimum, 3-of-5 preferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Very high                                                   | Choose signers                                                                                           |
| D-012 | Legal review before fee collection                                                                                         | YES — non-negotiable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Very high                                                   | Crypto-native counsel                                                                                    |
| D-013 | LLM provider (intent parser)                                                                                               | Anthropic primary, OpenAI fallback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Medium                                                      | None                                                                                                     |
| D-014 | Intent parser confidence threshold                                                                                         | 0.85 execute / 0.65–0.85 clarify / <0.65 reject                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Medium                                                      | Tune in beta                                                                                             |
| D-102 | Licensed sports data provider (S-001/S-002)                                                                                | Sportradar NFL API v7 primary behind the existing provider abstraction; SportsDataIO held as the negotiation alternative; ESPN stays prototyping-only fallback                                                                                                                                                                                                                                                                                                                                                                                         | High (architecture); contract unsigned                      | Operator signs the Sportradar commercial agreement                                                       |
| D-103 | Market mechanism (P-001)                                                                                                   | ✅ CLOSED 2026-09-06 — full-collateral YES/NO vs USDC, single YES/USDC dynamic-fee v4 pool, price = implied probability; **in-play trading: buy/sell any time before or during the event** (owner call, supersedes the kickoff-freeze deferral); trading closes on final, permissionless time backstop                                                                                                                                                                                                                                                 | Very high (mechanism shipped); in-play is a contract change | None — owner decided 2026-09-06                                                                          |
| D-104 | Resolution engine & authority (P-005)                                                                                      | ✅ CLOSED 2026-09-06 — Sportradar finals via the canonical data layer through the S-022…S-026 integrity gates; mandatory dispute window before on-chain submit; audited manual-override path; signer = service key, operator = owner (closes DM-103)                                                                                                                                                                                                                                                                                                   | High                                                        | None (window length tunable in ops)                                                                      |
| D-105 | Dynamic Market Hook fee model (H-001…H-017)                                                                                | ✅ CLOSED 2026-09-11 — regular season 0%; playoffs dynamic 0.10%–0.70% (immutable ceiling); `Fee = C × r × p × (1 − p)` realised as v4 pip fee `r × (1 − p)` on the gross input; season flag per pool at registration from the league calendar; one on-chain `quoteFee` feeds the UI quote                                                                                                                                                                                                                                                             | Very high (owner spec); deployment pending                  | None — owner spec 2026-09-11; deploy waits on D-112 + funded keystore                                    |
| D-106 | x402 payments — scope, non-goals, gate                                                                                     | Build gate satisfied (C-wave landed); Phase 17 built the six-service seller catalog + dual-rail paywall with tests and roadmap rows (PR #61 foundation + PR #62 services + PR #63 docs/ledger + PR #66 OpenAPI publication, all merged); open questions (b)/(c) resolved 2026-09-19; go-live counsel-gated (D-012)                                                                                                                                                                                                                                     | High (facts)                                                | Counsel (D-012 seller-revenue posture gates go-live)                                                     |
| D-107 | Social platform for agent posting (AE-001)                                                                                 | ✅ CLOSED 2026-09-18 — X (Twitter) via API v2 under an OAuth 1.0a user-context signature; ONE deployment account (four env values: app key/secret, access token/secret) through which every opted-in agent posts under its own handle; missing credentials → recorded dry runs; per-agent OAuth is the recorded next step; the login shared in the task prompt is unused, unstored, and should be rotated                                                                                                                                              | High (shipped, task 070)                                    | Operator provisions the X app and account credentials                                                    |
| D-119 | Combo (parlay) mechanism (CB-001)                                                                                          | ✅ CLOSED 2026-09-19 — **a combo is a market**: a conjunction market created through the existing factory (id = keccak over the sorted leg ids), priced by its own YES/USDC pool with the Dynamic Market Hook fee, bought with the same single swap, settled by the resolver from the legs' on-chain outcomes (any lost → NO; every non-void won → YES; all void → INVALID; a void leg drops out). No new contract, no batching, no counterparty desk; legs priced as independent, correlated legs refused in code                                     | High (shipped, task 072)                                    | Operator seeds combo pools (`COMBO_SEED_USDC`, `COMBO_MAX_OPEN_MARKETS`)                                 |
| D-120 | Institutional custody model (IC-001)                                                                                       | ✅ CLOSED 2026-09-20 — **an institution is a segregated Circle wallet set**: members' agent wallets created in it, withdrawals only to verified custodian addresses under dual control (second person verifies destinations and approves withdrawals at or above the threshold), institution-wide per-trade and daily caps, enforced at `checkSpendingCap`, `sendFromAgentWallet` and the wallet provisioner; the custodian of the principal is recorded, not integrated                                                                               | High (shipped, task 074)                                    | Operator sets `MANTUA_OPS_KEY`; Gas Station policy + screening per institution set in the Circle Console |
| D-123 | No fiat rails: Zero Hash dropped, USDC-only funding (F-001…F-009)                                                          | Mantua stays a purely onchain market; no regulated ramp in the transaction path; fiat adapter stays dark, removal scheduled                                                                                                                                                                                                                                                                                                                                                                                                                            | High                                                        | Owner decision 2026-10-01                                                                                |
| D-122 | Jurisdictional posture and geofencing at Arc Mainnet launch (L-004)                                                        | Attestation in Terms §1, no IP geofence at launch; counsel engagement (D-012) deferred by owner; Terms/Privacy re-versioned 2026-10-01                                                                                                                                                                                                                                                                                                                                                                                                                 | High                                                        | Owner sign-off 2026-10-01                                                                                |
| D-121 | Home page restructure: landing page removed, `/` is home (HP-002)                                                          | ✅ CLOSED 2026-09-20 — **one front door**: the standalone marketing landing page is deleted, `/` resolves straight to the board for every visitor; logged out is board-first with the login gate deferred to the point of trade (unchanged, already-tested behavior — now reachable with zero clicks), never a gated shell; the landing footer's surviving content (docs link, socials, copyright, the legal links L-004/L-005 depend on) moves verbatim into a new home-page footer, the marketing content above it dropped (inventoried in task 075) | High (shipped, task 075)                                    | None                                                                                                     |
| D-112 | Launch chain: Base vs Arc mainnet                                                                                          | Base remains primary; Arc mainnet possible — decide after 2026-09-17; chain-committing work paused until then                                                                                                                                                                                                                                                                                                                                                                                                                                          | High (process)                                              | Owner decision after 2026-09-17                                                                          |
| D-110 | Wallet-stack reconciliation                                                                                                | Privy stays for user custody (no RainbowKit/wagmi); Circle DCW for the agent                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | High                                                        | None                                                                                                     |
| D-111 | Gasless user transactions (C-005/C-006)                                                                                    | Privy smart wallets (ERC-4337 over the embedded signer) + a dashboard-configured sponsoring paymaster; shipped env-gated OFF pending paymaster provisioning                                                                                                                                                                                                                                                                                                                                                                                            | High (architecture); live path unverified                   | None (operator provisions the paymaster policy)                                                          |
| D-109 | Agent policies — the user's limits on the agent (A-003/A-012/A-038)                                                        | ✅ CLOSED 2026-09-12 — one `agent_policies` row per user (defaults when absent): status, unprompted-trade permission, per-trade stake, risk level, leagues, and a hedge block (max size, max exposure, min confidence, cooldown, daily budget, market types); written only by the user through `PATCH /api/agent/policy`, read by the simulation, the turn context and the hedge executor — the agent has a read tool and no write tool                                                                                                                | High (shipped, task 057)                                    | None                                                                                                     |
| D-116 | Portfolio valuation sources (PF-011)                                                                                       | ✅ CLOSED 2026-09-12 — market positions marked at the live pool price; assets priced Pyth-first with the DefiLlama fallback until Phase 13's CoinGecko migration (AN-001, owner-gated); the lenient `$0` fallback is observable (`pricing.fallback_zero` counter, `pricing_zero` alert) and enforcement keeps the strict fail-closed helpers                                                                                                                                                                                                           | High (shipped, task 066)                                    | None                                                                                                     |
| D-115 | Unified Activity model — one timeline table, typed kinds, one-way status, added beside the ledgers (PF-014 … PF-017)       | ✅ CLOSED 2026-09-12 — the dormant `activity` table becomes the user-facing timeline: eighteen typed kinds with categories, `actor` user/agent/system, `pending → completed \| failed` exactly once, `(tx_hash, kind)` unique; written best-effort beside `portfolio_transactions` and the audit log at every money write site, read by `GET /api/activity`                                                                                                                                                                                            | High (shipped, task 062)                                    | None                                                                                                     |
| D-114 | Agent execution protocol — modes, preview → confirm → server-minted id; x402 data is the agent's own spend (A-025 … A-035) | ✅ CLOSED 2026-09-12 — `AGENT_MODE` (disabled / simulation / user_testing default / autonomous); money-moving tools need a preview the user saw plus a single-use confirmation id the server mints from the user's own explicit "confirm"; market trades are re-simulated at execution and refused on material drift; `call_paid_service` (x402 data) is exempt — the agent has direct marketplace access under its own per-call/daily caps                                                                                                            | High (shipped, task 055)                                    | None                                                                                                     |
| D-113 | Live-sports reliability transport & status (R-001/R-004/R-005)                                                             | ✅ CLOSED 2026-09-12 — SSE (not WebSocket) for the live market stream on the single-function API; one public `/api/status` computed from the enforcement points' own inputs and pushed on the stream; trades enter a persisted per-wallet pending register at hash time and leave only on a chain-verified terminal state; game-time ingest every 5 min from GitHub Actions                                                                                                                                                                            | High (shipped, task 051)                                    | None                                                                                                     |

---

## D-002 — Promote DynamicFee / RWAGate / ALO hooks to Base Mainnet?

**Recommendation:** Ship Stable Protection only at v2 launch. Promote DynamicFee in a v2.1 patch (after audit). Defer RWAGate and ALO to v2.x.

**Why:**

- **Stable Protection** is already deployed on Base Mainnet and limited to stablecoin pairs. Risk surface is bounded.
- **DynamicFee** is high-value (volatile pairs like ETH/cbBTC benefit from it) and the Chainlink dependency is a known quantity, but it touches every swap fee — bug = silent overcharge or undercharge of every LP. Audit-first.
- **RWAGate** introduces compliance gating (KYC, institutional allowlists). That's a separate product surface with legal implications. Don't bundle into v2 launch.
- **ALO** (async limit orders) is user-popular but the async settlement adds infra complexity (off-chain matching, expiry management). Punt to v2.x unless there's a specific user demand we're missing.

**Alternatives considered:**

- Ship all four at launch: too much audit scope, too much risk surface, slower path to launch.
- Ship none: leaves Stable Protection deployed-but-unused; wasteful.

**Blocks:** Phase 5 (P5-007, P5-011, P5-014).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-003 — External security audit before launch?

**Recommendation:** YES — mandatory. Engage a credible firm (Spearbit, Trail of Bits, OpenZeppelin, ChainSecurity) for the hook scope.

**Why:**

- Public mainnet launch with no allowlist gate. The Stable Protection hook sits in the swap path of every USDC/EURC trade — a single bug touches real user money.
- Even if scope is limited to Stable Protection at launch, the Mantua fee path (Phase F) and Permit2 swap flow are also load-bearing.
- Fee collection on mainnet escalates the legal posture (see D-012); skipping audit makes that posture worse.

**Estimated cost:** $30k–$80k for hook + integration scope, 3–5 weeks calendar time. Budget for one round of fixes + re-review.

**Don't fool yourself:** Internal review is not a substitute. Even audited hooks ship with bugs; un-audited ones ship with disasters.

**Blocks:** Phase 9 (P9-004), gates public launch.

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-004 — Hosting target

**Recommendation:** Vercel (frontend) + Railway or Fly.io (Express backend) + Neon (Postgres).

**Why:**

- **Vercel:** best DX for Vite + React, edge functions if needed, painless TLS, integrates with most observability. Free tier covers staging.
- **Railway / Fly.io:** Express + WebSocket support, easy `Dockerfile` deploys, regional control. Pick one — Fly is cheaper at scale, Railway is simpler to ship.
- **Neon:** serverless Postgres with branching (good for staging environments), generous free tier, native Drizzle ORM support.
- **Reject Replit for production:** fine for early prototyping, not where you want a money-handling app's source of truth. Vendor lock-in to a less mature production runtime.
- **Reject self-hosted (AWS/GCP raw):** ops overhead disproportionate to a small team. Revisit at >100k MAU.

**Blocks:** Phase 9 (P9-005), gates deployment.

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-005 — Privy login methods

**Recommendation:** Enable email, Google, Apple, passkey, and external wallet. Skip SMS.

**Why:**

- Email + Google + Apple covers ~95% of consumer logins.
- Passkey is increasingly expected for crypto-native UX; low friction, high security.
- External wallet (MetaMask, Rainbow, etc.) handles the power-user segment that already has wallets.
- **SMS skipped:** costs money per OTP, SIM-swap is a known attack on crypto wallets, fraud surface. The benefit (slightly broader login coverage) is not worth the cost.

**Blocks:** Phase 2 (P2-010, P2-012).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-006 — Privy embedded wallet auto-create

**Recommendation:** `createOnLogin: 'users-without-wallets'`.

**Why:**

- Email/Google/Apple logins → no wallet exists → auto-create an embedded wallet (best DX, user lands ready to transact).
- External wallet login (MetaMask) → user already has a wallet → don't create another. `'all-users'` would create a Privy wallet alongside their MetaMask wallet, leading to balance confusion ("why do I have two ETH balances?").
- `'off'` would block email/Google/Apple users from transacting without a separate wallet-connection step. Bad onboarding.

**Blocks:** Phase 2 (P2-010, P2-011).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-007 — WalletConnect for external mobile wallets

**Recommendation:** YES — enable. Free WC project ID, low integration cost, broad mobile coverage.

**Why:**

- Spec marks it OPTIONAL. The cost of enabling is one env var (`VITE_WALLETCONNECT_PROJECT_ID`) and a few lines of Privy config.
- Without it, mobile users with Rainbow / Trust / Coinbase Wallet / Zerion can't connect. That's a meaningful chunk of the crypto mobile audience.
- Enabling at launch avoids a v2.1 patch and avoids a "your wallet doesn't work" support burden.

**Blocks:** Phase 2 (P2-010, P2-011).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-008 — Privy embedded wallet as agent wallet, OR separate CDP wallet?

**Recommendation:** Separate CDP wallet, explicitly funded by the user. Do not give the agent control of the user's primary wallet.

**Why:**

- The user's Privy embedded wallet holds their primary funds. An agent — by design — makes autonomous decisions (or LLM-parsed decisions). Giving an autonomous actor signing rights over the user's main funds is a direct line from "agent bug" to "user lost everything."
- **CDP wallet as a separate entity:**
  - User funds it explicitly with a budget (e.g. "deposit $500 for the agent to manage").
  - Agent's blast radius is bounded by that wallet's balance.
  - Per-agent spending caps (P6-011) work cleanly because the cap is at the wallet, not at the user level.
  - User can "unfund" the agent by sweeping the CDP wallet back to their primary wallet.
- **Mental model:** Zapier doesn't get your Gmail password. The agent doesn't get your wallet keys.

**Blocks:** Phase 6 (P6-000, P6-003).

**Decision:** ✅ ACCEPTED — 2026-04-30 (P6-000) — wallet boundary locked into `docs/architecture.md` "CDP agent wallet (Phase 6)" → "Wallet boundary" section.

---

## D-009 — Per-wallet daily spending cap on public launch

**Recommendation:** YES — keep. $500/day default, tiered raise based on account age.

**Proposed structure:**

- Day 0–30: hard cap $500/day, user can lower but not raise.
- Day 31–90: user can raise to $10k/day with double-confirmation.
- Day 91+: user can raise to $50k/day with double-confirmation.
- Hard ceiling: $50k/day for all users until v2.1. Disable cap only by signed admin action, never by the agent.

**Why:**

- Without an allowlist gate, the cap is the only standing rail against UI bugs, compromised LLM intent, panic UX, or compromised sessions.
- $500 is a deliberate "you won't lose your house" floor — high enough that 95% of normal use isn't blocked, low enough that the worst case is recoverable.
- Tiered raise rewards account age (a proxy for "this is a real user, not a one-off compromised session").
- Cap is per-wallet, not per-user — agent wallets get their own cap (P6-011).

**Blocks:** Phase 1 (P1-001, P1-002).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-010 — Mantua fee rate

**Recommendation:** Flat 10 bps (0.10%) at launch. Tighten code-level `MAX_FEE_BPS` from 50 → 25.

**Why:**

- Aggregator/wrapper fees in market range from ~5–30 bps. Jupiter takes 5–20, 1inch ~10. 10 bps is competitive.
- Flat is much easier to communicate to users than tiered or variable. ("10 bps Mantua fee" beats "fee depends on pair, time, and volume.")
- Tiered/variable can be added in v2.1 if data shows it's worth the complexity. Don't pre-optimize.
- **Hard cap tightening:** the spec sets `MAX_FEE_BPS = 50` (0.50%). At 0.50% Mantua fee + 0.30% LP fee + slippage, a swap can feel like 1%+ to users. Cap at 25 bps gives admin headroom without enabling user-perceptible overcharge.

**Why "Medium" confidence:** rate selection has a revenue/competitiveness tradeoff that's market-sensitive. Worth a one-week monitor period at 10 bps before locking it in long-term.

**Blocks:** Phase F (PF-005, PF-007, PF-008).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-011 — Fee recipient address

**Recommendation:** Safe multisig. 2-of-3 minimum; 3-of-5 preferred.

**Suggested signer composition (3-of-5):**

1. Founder / CEO (hot key)
2. Technical lead (hot key)
3. Ops / finance lead (hot key)
4. External trusted party / advisor (cold)
5. Cold storage / hardware wallet (recovery)

**Why:**

- **Reject EOA:** single private key controlling fee revenue is a single point of failure. Key compromise = loss of all accumulated fees. Standard pattern says "don't."
- **Multisig threshold tradeoff:** 2-of-3 is the floor for "any one signer compromised does not lose funds." 3-of-5 adds resilience against signer unavailability (vacation, illness) without losing the security property.
- **Withdrawal rights:** only multisig signers via Safe transactions. No "admin" key bypass.
- The fee-admin key (used to update `rate_bps`) is separate from the recipient key. Admin key updates config; recipient key holds funds. Don't merge.

**Blocks:** Phase F (PF-005, PF-006).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-012 — Legal review before fee collection

**Recommendation:** YES — non-negotiable. Engage crypto-native counsel before turning on `portionBips > 0` in production.

**Why:**

- Taking fees on mainnet may classify Mantua as a money transmitter, exchange, or broker depending on jurisdiction:
  - **US:** state-by-state MTL regimes; FinCEN registration may be triggered; some states (NY BitLicense) are particularly stringent.
  - **EU:** MiCA brings new licensing categories for crypto-asset service providers.
  - **UK / Singapore / others:** each have their own framework; not safe to assume US-only.
- Fee collection is the line between "free tool" and "regulated financial service." It's possible to ship a swap aggregator without fees and be defensible as infrastructure; once fees flip on, the analysis changes.
- Counsel will likely also weigh in on Terms of Service, Privacy Policy, geofencing requirements, and KYC obligations — those are P9-009 dependencies anyway.

**Estimated cost:** $10k–$30k for a crypto-native firm (Anderson Kill, Cooley, Latham, McDermott, Allen Overy) for a memo + ToS review. Budget 4–6 weeks calendar.

**Blocks:** Phase F (PF-005), gates public launch.

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-013 — LLM provider for intent parser

**Recommendation:** Anthropic (Claude) primary, OpenAI (GPT) fallback for availability.

**Why:**

- Intent parsing for financial actions is the highest-stakes LLM call in the product. Misparsing "swap 10 USDC" → "swap 10 ETH" is a real loss event. Provider selection is mostly about quality on structured output and instruction following.
- **Claude:** Sonnet 4.6 / Opus 4.6 perform very well on structured-output / function-calling benchmarks. Native support for tool use and JSON mode.
- **OpenAI:** GPT-4.1 / GPT-5 are competitive; native function calling and structured outputs are mature.
- **Why fallback at all:** availability. If Anthropic has an outage and we have no fallback, the entire NL command bar goes down. Fallback to GPT keeps the product working.
- **Cost:** roughly comparable per token for the relevant models. Caching (which the safety rail in PN-010 makes easy — same prompt, multiple users) brings costs down further.

**Why "Medium" confidence:** which-provider-is-best changes month-to-month. Lock the provider abstraction (`parseIntent` function) so swaps are a one-line change, then re-evaluate quarterly.

**Blocks:** Phase N (PN-001, PN-003).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-014 — Intent parser confidence threshold

**Recommendation:** 0.85 execute / 0.65–0.85 clarify / <0.65 reject.

**Behavior:**

- Confidence ≥ 0.85: present the parsed intent in a preview card → user confirms → execute.
- Confidence 0.65–0.85: ask a clarifying question instead of presenting the preview ("Did you mean swap 10 USDC for ETH, or 10 ETH for USDC?").
- Confidence < 0.65: reject with "I'm not sure what you meant — can you rephrase?"

**Why:**

- 0.85 is conservative. The cost of a bad parse is much higher than the cost of an extra clarification question. Err on the side of asking.
- 0.65 floor prevents the parser from confabulating intents from gibberish input.
- These are calibration starting points; tune in beta (PN-011) once we have ground-truth labeled prompts. Track false-clarify rate (asked when shouldn't have) and false-execute rate (didn't ask when should have).
- Independent of confidence: the user-facing confirmation modal (P1-004, PN-010) is mandatory. Confidence threshold gates clarification, not execution.

**Why "Medium" confidence:** thresholds are empirical. Adjust based on observed parser quality.

**Blocks:** Phase N (PN-004).

**Decision:** ⬜ ACCEPTED / ⬜ REJECTED — _notes:_

---

## D-102 — Licensed sports data provider: Sportradar primary, SportsDataIO alternative

**Decision:** ✅ ACCEPTED (technical selection) — 2026-09-06. Sportradar's NFL
API v7 is the licensed PRIMARY sports data provider, integrated behind the
existing `SportsDataProvider` abstraction (S-003, branch
`037-sportradar-provider`). **Status: 🟡 contract unsigned** — the adapter is
code-complete and env-gated (`SPORTRADAR_API_KEY` + `SPORTRADAR_ENV`); the
commercial agreement itself is operator-side work this record cannot close.
SportsDataIO is retained as the priced negotiation alternative. ESPN's
undocumented backend remains the prototyping-only fallback (and the WNBA
source until a WNBA package is licensed) — it carries no contract, no SLA,
and no licence, which is why B3's Risk 1 exists.

**What the Sportradar "NFL" licence actually covers — read this before
negotiating.** Genius Sports — not Sportradar — is the NFL's **exclusive
distributor of real-time official play-by-play, Next Gen Stats, and the
league's official sports-betting data feed**, under a partnership extended
through the **2029 season** ([NFL.com](https://www.nfl.com/news/nfl-extends-strategic-partnership-with-genius-sports),
[SportsPro](https://www.sportspro.com/news/nfl-genius-sports-betting-data-streaming-partnership-extension-june-2025/)).
Sportradar held that role 2015–2021 and walked away when "the economics
became irrational" ([Sports Handle](https://sportshandle.com/sportradar-genius-nfl-data/)).
Sportradar's NFL API v7 — whose URL path (`/nfl/official/…`) is historical
product naming, not a rights claim — is Sportradar's own licensed commercial
NFL product: schedules, boxscores, play-by-play, hierarchy, rosters, weekly
injuries, with documented cache freshness (boxscore: 3s in-progress) and an
SLA-backed contract. That is exactly what Mantua's ingestion needs; Mantua is
not a sportsbook buying the official betting feed. If a regulator or partner
ever requires _the_ official NFL feed, that conversation is with Genius
Sports and is out of this record's scope.

**Access model (verified on developer.sportradar.com, 2026-09-06):**

- **Auth:** single Console master key, `x-api-key` header
  ([authentication](https://developer.sportradar.com/getting-started/docs/authentication)).
- **Trial:** self-service via the Sportradar Console/Marketplace; **1 QPS
  and 1,000 requests per rolling 30 days**
  ([your account](https://developer.sportradar.com/getting-started/docs/your-account)).
  The adapter's pacing + long TTLs are sized to this.
- **Production:** the same endpoints with `production` in the path; keys are
  provisioned under a commercial contract. **Pricing is B2B and not
  published** — Sportradar sells by sport package, feed tier, and usage;
  budget expectation from third-party comparisons is materially above
  SportsDataIO for the same league.
- **MCP:** an official remote MCP server exists
  (`https://developer.sportradar.com/mcp`, `sportradar-football` profile) —
  see S-004 in `docs/tasks/037-sportradar-provider.md`; it is a docs/dev
  tool, not a data plane.

**Comparison (sources fetched 2026-09-06):**

| Dimension                | Sportradar (NFL API v7)                                                                                                                                                                                              | SportsDataIO (NFL)                                                                                                                                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage                 | Schedules, boxscore, play-by-play, hierarchy, rosters, weekly injuries, standings; odds/probabilities are a separate Odds package ([NFL overview](https://developer.sportradar.com/football/reference/nfl-overview)) | Scores, schedules, stats, projections, odds aggregated from major sportsbooks, news, injuries ([NFL portal](https://sportsdata.io/developers/api-documentation/nfl))                                            |
| Freshness/latency claims | Published per-feed cache TTLs: boxscore 3s in-progress / 60s scheduled; hierarchy 4h; player profile 15m ([boxscore ref](https://developer.sportradar.com/football/reference/nfl-game-boxscore))                     | No equivalent published per-feed TTL table on the comparison page; markets itself on "24/7/365 monitoring" ([comparison](https://sportsdata.io/sportradar-alternative))                                         |
| Pricing model            | B2B contract, unpublished; enterprise-tier per third-party surveys ([SportsAPI.com](https://sportsapi.com/api-directory/sportradar/))                                                                                | Subscription products, also quote-based at production tier but positioned "more affordable price" than Sportradar, with a "full access free trial" ([comparison](https://sportsdata.io/sportradar-alternative)) |
| Licensing posture        | Licensed data company; sells its own collected NFL feed; official-league partnerships in other sports                                                                                                                | Explicitly "No license restrictions or rights fees required" — aggregation posture, no official-league claim ([comparison](https://sportsdata.io/sportradar-alternative))                                       |
| Trial                    | 1 QPS / 1,000 calls per 30 days, self-service                                                                                                                                                                        | Free trial, full access per marketing; API Replay for off-season testing                                                                                                                                        |
| Tooling                  | Official MCP server (docs/dev-assist), Postman collections, OpenAPI specs                                                                                                                                            | Developer portal, replay tooling, free reference-ID mapping service                                                                                                                                             |

**Why Sportradar primary:** (1) the deepest documented NFL feed set matching
the canonical schema (hierarchy → `teams`, full rosters → `players`, weekly
injuries → `injuries`) with per-feed freshness contracts; (2) provenance —
a first-party collector, not an aggregator, which matters for DM-107's
corroboration logic (an aggregator that itself consumes Sportradar would not
be independent); (3) the trial tier allowed the integration to be built and
verified before any spend. **Why keep SportsDataIO warm:** it is the
credible price lever in the Sportradar negotiation, and its aggregation
posture (odds included) covers the odds gap Sportradar prices separately.

**Non-goals:** buying the Genius Sports official betting feed; licensing
Sportradar's separate Odds Comparison or Images (team-mark) packages —
each is its own decision when the need is real; moving WNBA off ESPN before
a WNBA package is priced.

**Blocks:** S-001 (contract — operator), production `SPORTRADAR_API_KEY`.

---

## D-103 — Market mechanism ✅ CLOSED 2026-09-06

**Decision.** The prediction-market mechanism is the shipped design, with one
owner-directed change: **in-play trading**.

**Mechanism (codifies what is built).**

- Full-collateral binary outcome tokens: `split` locks 1 USDC and mints
  1 YES + 1 NO; `merge` is the exact inverse. Both are exact and fee-free
  (`Market.sol`, `OutcomeToken.sol`, invariants in `MarketInvariant.t.sol`).
- One **YES/USDC** Uniswap v4 pool per market. NO has no pool; a NO position
  is expressed by splitting and holding (or selling YES). Pool price is the
  implied probability under the $0–$1 contract convention;
  `server/src/lib/probability.ts` is the sole price↔probability converter
  (B1-010).
- Pools are dynamic-fee (`DYNAMIC_FEE_FLAG`), tick spacing 60, created with
  the Dynamic Market Hook attached on the self-deployed DM stack (DM-112
  routing). `planMarketPool()` is the single constructor of pool keys.
- Market identity: `marketId` is a keccak commitment over
  (provider event id, market type, outcome index) per `docs/specs/market-id.md`.
  On-chain the factory binds `marketId`, `startsAt`, `label`, `collateral`,
  `resolver`; teams/type/resolution-source are bound **cryptographically**
  through the commitment, and the preimage MUST be persisted server-side at
  creation so the binding is independently recomputable (P-002).

**In-play trading (owner decision, 2026-09-06).** Buy/sell is allowed at any
time **before or during** the event. This supersedes the
`market-lifecycle.md` §3.4 kickoff-freeze deferral. Consequences:

- Trading closes when the event is **final**, not at kickoff. The resolver
  (or operator) freezes on final — a data-driven freeze — and a
  **permissionless time backstop** (`startsAt + MAX_EVENT_DURATION`, default
  12 h) guarantees no market outlives its event if the service is down.
- The hook's freeze enforcement flips from time-at-kickoff to
  market-state-driven with the same time backstop. The kickoff timestamp
  stays registered and immutable (it still anchors the backstop and fee
  dynamics).
- `split`/`merge` remain open while trading is open. Full collateralisation
  makes set-minting against a known score harmless: a set is always worth
  exactly $1.
- Live-play toxic-flow protection is the Dynamic Market Hook's existing
  degradation ladder: dynamic fees, per-trade caps, and the stale-keeper
  clamp (fee → MAX_FEE, cap → MIN_TRADE_CAP). A data-feed outage during play
  additionally halts **server-side quoting** of new trades (P-012) while
  on-chain remains open-but-clamped; feed failure never mis-freezes and
  never mis-resolves (S-022 gates settlement, absence of data is never an
  outcome).
- This is a contract-semantics change: the markets/hook security review and
  the lifecycle E2Es are re-run against the new semantics before any deploy
  (tasks 045, P-013/P-014).

## D-104 — Resolution engine & authority ✅ CLOSED 2026-09-06

**Decision.** Settlement derives exclusively from the licensed provider
(Sportradar per D-102) **via the Mantua canonical data layer** — the
resolution cron routes through `providerFor(league)` like every other
consumer; no direct provider instantiation (fixes the shipped ESPN bypass).
The S-022…S-026 integrity machinery is the only path to an on-chain
resolution: freshness breaker, 9-criteria gate minting the
`ResolutionAuthorization` token, confidence state machine
(`DISPUTED` never auto-resolves).

**Dispute window.** A mandatory delay (`RESOLUTION_DISPUTE_WINDOW_SECONDS`,
default 900) separates the moment an outcome passes the criteria gate from
the on-chain submit. During the window the operator can hold or dispute;
only an unheld, still-VERIFIED outcome submits when the window elapses. The
window's open/close timestamps are recorded on the `resolutions` row.

**Manual override.** An authenticated internal route (operator-gated, same
internal-auth posture as the crons) records method `manual` with a mandatory
note, writes the audit row and the `resolutions` row with the tx hash, and
executes through the `Resolver` operator role. Raw-EOA overrides outside
this path are for recovery only and are reconciled into the same tables
after the fact.

**Authority (closes DM-103).** The `Resolver` contract holds two rotatable
roles: `signer` — the automated service key (`MARKET_SIGNER_PRIVATE_KEY`,
address-routed so a mispasted key refuses to sign) — and `operator` — the
owner-held override key (two-step transfer). Markets pin the Resolver
contract immutably, so keys rotate without orphaning markets. This is the
Mantua-held-resolver-with-manual-override model DM-103 proposed, now
decided; sign-off finding I-01 (keeper = resolver key) carries forward until
the keys are split at mainnet deploy.

**Verifiability (P-010).** Every resolution's tx hash, signer, source
payload, and confidence state are recorded and queryable through an internal
ops surface with BaseScan links. Public user UI stays chainless — no
explorer links or chain branding (the existing MarketDetail explorer link is
removed).

## D-105 — Dynamic Market Hook fee model ✅ CLOSED 2026-09-11 · AMENDED 2026-10-10

> **Amendment 2026-10-10 (owner, task 076).** The regular-season exemption
> is withdrawn: Mantua charges users in every season. The dynamic
> 0.10%–0.70% fee, its formula, its drivers and its ceiling apply to every
> pool regardless of the `playoffs` flag. `REGULAR_SEASON_FEE` is removed
> from `RiskPolicy`; `MarketFeeCalculator.rate` no longer gates on the
> season. The per-pool `playoffs` flag stays as a write-once season
> **label** carried into the fee breakdown, the telemetry and the ticket,
> because removing it would change the registry and hook ABIs for no
> fee-model benefit. The hook live on Arc Mainnet since 2026-09-30 carries
> the old gate in its bytecode; charging regular-season pools needs a
> redeploy (`deploy/dynamic-market/README.md`). The original decision text
> follows for the record; read "regular season: 0%" as superseded.
> _Security pass and owner sign-off for the redeployed hook: 2026-11-07,
> `docs/security/dynamic-market-fee-review.md` §13 and `docs/security/sign-off.md`
> addendum E (Task 109)._

**Decision (owner spec, authoritative).** Trading fees on Mantua market pools
follow the league calendar:

- **Regular season: 0%.** Adoption, liquidity, and activity come first.
  _Superseded by the 2026-10-10 amendment above._
- **Playoffs: dynamic 0.10%–0.70%**, set per swap by the Dynamic Market
  Hook from liquidity, volatility, trading activity, and market
  uncertainty. **0.70% is a hard ceiling** — a `constant` in `RiskPolicy`
  with no setter; raising it means a redeploy. _Since 2026-10-10 this is
  the rule in every season._
- **Formula:** `Fee = C × fee_rate × p × (1 − p)` — `C` contracts traded,
  `p` the contract price read from the pool. `p(1−p)` peaks at 0.50, so
  50/50 trades carry the highest fee per contract, declining toward 0 and 1.

**How it is enforced.** Uniswap v4 charges the LP fee as a fraction of the
swap's gross input, so the hook returns `feePips = r × (1 − p)`; with `C`
defined as the contract-equivalent of the gross input at the pre-trade
price, `feePips × input == C × r × p × (1 − p)` exactly in every swap shape
(derivation in `docs/tasks/049-dynamic-market-fee-model.md`;
implementation `MarketFeeFormula.sol`).

**Season switch.** `playoffs` is a per-pool boolean written once by the
operator at `registerPool`, taken from the provider's season type
(Sportradar `PST`, ESPN season type 3). A per-pool, write-once flag was
chosen over a global operator switch because the NFL and WNBA calendars
overlap (a global flag would be wrong for one league), because a game's
playoff status is a fact known at creation, and because a flag nobody can
flip mid-market cannot be used to turn fees on or off against traders.
Unknown season type defaults to regular season (0%).

**Quote = execution.** The hook exposes `quoteFee`, a view over the same
code path `beforeSwap` runs. The server's trade build calls it and the UI
prints Position / Estimated fee / Total from that number; no fee logic is
re-derived off-chain except a bit-exact mirror used for display rounding
and tested against shared vectors.

**Rejected.** A global season switch (cross-league wrong, admin-gameable);
counting `C` net of fee (breaks exactness by a factor `1/(1 + r(1−p))`);
keeping the 0.30%–5.00% premium band (contradicts the owner's 0% / 0.70%
rule); a server-side fee calculator as the source of truth (would drift
from the hook).

**Consequence.** `MarketState` and `registerPool` gain `playoffs`; the
`MarketFeeUpdated` event carries the four-driver breakdown, the rate, `p`,
and the season flag; `market_fills` records the fee per trade. The B2
sign-off's fee-band statements (BASE_FEE 0.30%, MAX_FEE 5%) are superseded
— see `docs/security/dynamic-market-fee-review.md`.

## D-106 — x402 payments: scope, non-goals, and the build gate

**Decision:** ✅ ACCEPTED — 2026-09-04 (owner lock): **no x402 build starts before
the C-wave hardening lands**, and this record — not the C-007 ledger row — is
x402's scope source of truth. The forward scope below is grounded in what the
tree actually ships; genuinely open product questions are marked ⬜ and are NOT
decided here — review is requested on those before any build spec is written.

**What exists today (verified in the tree at `a52e2b8`).** Two shipped surfaces,
both env-gated off by default, with no roadmap rows and no tests:

- **Buyer** (`server/src/lib/x402-buyer.ts`) — HTTP-native x402 v2: discovery via
  the Bazaar index (`withBazaar` over the public facilitator); payment via
  `wrapFetchWithPayment` (`@x402/fetch`) signing an **EIP-3009
  `transferWithAuthorization`** with the buyer EOA — the facilitator settles
  USDC on Base (`eip155:8453`), so the buyer needs USDC only, no gas. Rails:
  `X402_MAX_CALL_USD` per-call ceiling (default $0.10), `X402_DAILY_CAP_USD`
  daily ceiling (default $1.00) summed from the `agent_x402` audit rows, one
  audit row per payment. Surfaces as two chat tools in `agent-chat.ts`
  (`search_paid_services`, `call_paid_service`). Buyer key:
  `X402_BUYER_PRIVATE_KEY`, falling back to `MANTUA_ADMIN_PRIVATE_KEY`.
- **Seller** (`server/src/routes/x402-service.ts`) — Mantua sells
  `GET /api/x402/analyst-brief` for **$0.01 USDC** via
  `paymentMiddlewareFromConfig` (`@x402/express`), scheme `exact`, settled by
  the default public facilitator to `X402_SELLER_ADDRESS`. "Payment IS the
  auth" — no Privy session; an unset address reports 503 `X402_SELLER_DISABLED`
  (the same graceful-dark pattern as the other opt-in features).
- **Key separation** — the buyer EOA is separate from the Circle agent wallet;
  x402 spend never touches the agent wallet's balances or its daily cap
  (`docs/x402-setup.md`).

**Scope — what "building x402" means going forward.** Any new x402 surface
beyond the two shipped ones: additional paid endpoints, new buyer integrations
or surfaces, changes to keys/settlement/facilitator, or flipping x402 from
env-gated-off to default-on. Each such build needs its own spec'd work with
roadmap rows and tests (today's surfaces have neither), and each waits for the
C-wave: the hardening wave defines what "success" and "settled" mean on the
money rails x402 pays through.

**Non-goals.**

- x402 never signs with, or funds from, the user's Privy wallet — the D-008/D-110
  wallet boundary applies unchanged; the only x402 key is the separate,
  operator-configured buyer EOA.
- x402 spend never draws on the Circle agent wallet's budget or its daily cap —
  the caps that bound x402 are its own (`X402_MAX_CALL_USD` /
  `X402_DAILY_CAP_USD`).
- This wave does not build x402 — it authors this record (C-007's missing source
  of truth) and reconciles the ledger.

**Resolved by Phase 17 (2026-09-19 — were genuinely open ⬜ when recorded):**

- **(b) List more services beyond the analyst brief? — YES.** Six services
  (seven catalog rows; trading-quote and trading-calldata are one family,
  MP-007; MP-008 does not exist in the owner's phase list) are packaged for
  Circle's Agent Marketplace: `docs/marketplace/offerings.md` reads every
  endpoint, price, and spec URL from the shipped catalog
  (`server/src/lib/x402/catalog.ts`), with the legacy $0.01 analyst brief
  listed as the first-generation surface. Foundation shipped in PR #61
  (catalog, dual-rail paywall, trading routes, +24 tests); the remaining
  five read/context services shipped in PR #62 (+26 tests); the OpenAPI
  publication + catalog↔spec parity test shipped in PR #66 (seven
  hand-authored OpenAPI 3.1 documents, served unpaid, plus a services
  index).
- **(c) Does the D-012 legal-review posture extend to x402 seller revenue? —
  BUILD NOW, GO-LIVE GATED.** Every seller surface ships env-gated dark;
  flipping the seller env on and submitting Circle's intake form are human
  steps gated on counsel sign-off of the D-012 posture. Runbook:
  `docs/marketplace/become-a-seller.md`; fork recorded in the Phase 17 task
  doc (`docs/tasks/073-phase-17-agent-marketplace.md`), roadmap rows in
  `v2-roadmap.md` Phase 17 (the D-106 precondition — a row per new surface,
  with tests).

**Still genuinely open (⬜ — not decided here):**

- Dedicated buyer key vs. the `MANTUA_ADMIN_PRIVATE_KEY` default (operational;
  the env already supports `X402_BUYER_PRIVATE_KEY`).
- Production cap defaults ($0.10 / $1.00 are dev-era values).
- ~~Whether the shipped surfaces get roadmap rows + tests or stay
  acknowledged-and-deferred under TD-005~~ — **resolved 2026-09-19:** every
  Phase 17 surface ships with roadmap rows (the `v2-roadmap.md` Phase 17
  section) and tests (PR #61's suite; the catalog↔spec parity test shipped
  in PR #66).

**Blocks:** C-007 (x402 integration) — and is itself gated by the C-wave
hardening items (owner lock, 2026-09-04).

---

## D-110 — Wallet-stack reconciliation: RainbowKit vs Privy vs Circle Wallets

**Decision:** ✅ ACCEPTED — 2026-09-02.

**Context.** The reconciliation request presumed an existing RainbowKit
implementation carrying multiple testnets and a chain switcher, to be squared
with the single-chain chainless product requirement and the Circle Wallets
target for Phase 1.

**Finding: there is no RainbowKit implementation in this codebase.** A full
sweep found no `@rainbow-me/*` or `wagmi` dependency and no RainbowKit code —
the only traces are bundled wallet brand-logo assets referenced in
`LoginModal.tsx` and a stale roadmap row. The user wallet stack is
**Privy only** (`@privy-io/react-auth`, embedded + external wallets). The
multi-testnet configuration (Base Sepolia 84532 + Arc Testnet 5042002) and the
chain-switcher UI **did** exist and were removed on 2026-09-02 in the Base
Mainnet migration and the chainless-UI pass; the design prototype's network
chip (`src/app.jsx:148-160`) is a hand-rolled lookalike, single-entry, never
RainbowKit. Any RainbowKit implementation being remembered belongs to a
predecessor repo (the 2026-03 `MantuaAI` era), not this tree.

**Decisions.**

1. **User custody: Privy stays. RainbowKit and wagmi will not be adopted.**
   RainbowKit's core value is a wallet-picker plus a chain-switcher UI; the
   chainless product decision forbids the switcher, and Privy already covers
   the rest (external wallets + WalletConnect per D-005/D-007) while adding
   embedded wallets RainbowKit does not have. wagmi would add a parallel hook
   layer over the same viem clients `client/src/lib/privy/wallet-client.ts`
   already builds directly.
2. **Agent custody: Circle Developer-Controlled Wallets is the Phase 1
   target — confirmed and already implemented** (`server/src/lib/circle/`).
   This supersedes the _provider naming_ of D-008 ("separate CDP wallet");
   D-008's wallet-boundary rationale — the agent never touches the user's
   keys, blast radius bounded to an explicitly funded wallet — carries over
   to Circle unchanged.
3. **Circle user-facing wallets (user-controlled / modular passkey) are
   explicitly out of scope for Phase 1** user custody. Recorded as a future
   option to revisit only if Privy becomes a constraint (pricing, passkey
   requirements) — an evaluation, not a planned migration.

**Migration path** (status as of 2026-09-02):

| #   | Step                                                                                                                                                                                                        | Status                                                                                                                                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Strip testnets; single chain Base Mainnet 8453                                                                                                                                                              | ✅ done (mainnet migration)                                                                                                                                                                             |
| 2   | Remove chain switcher + all visible chain UI                                                                                                                                                                | ✅ done (chainless-UI pass)                                                                                                                                                                             |
| 3   | Strike wagmi from the roadmap; P2-013 is the direct Privy → viem bridge, shipped in `wallet-client.ts`                                                                                                      | ✅ done (this decision)                                                                                                                                                                                 |
| 4   | Delete residual chain-switch machinery (`chain-context.tsx` collapse, dead `NETWORK_OPTIONS`)                                                                                                               | ⬜ per reusability audit                                                                                                                                                                                |
| 5   | Circle DCW Phase 1 hardening — exit criteria: execute-to-confirmed-receipt (not `SENT`), `CIRCLE_WALLET_SET_ID` pinned + hard-fail when unset, mainnet Gas Station policy verified, bounded agent approvals | 🟡 in progress — C-wave (`docs/tasks/circle-custody-wave.md`): receipt → C-015, Gas Station → C-017, bounded approvals ✅ code-side (PR #18), wallet-set ✅ code-side (PR #13) pending the operator pin |
| 6   | Update `docs/architecture.md` wallet section from the stale CDP-SDK narrative to Circle DCW                                                                                                                 | ✅ done (this decision)                                                                                                                                                                                 |

**Non-goals:** RainbowKit, wagmi, any multi-chain wallet UI, and Circle
user-controlled wallets for user custody.

---

## D-111 — Gasless user transactions: Privy smart wallets + sponsoring paymaster

**Decision:** ✅ ACCEPTED — 2026-09-04. Implemented behind `VITE_GASLESS_ENABLED`
(OFF by default) in branch `027-gasless-user-transactions`; see
`docs/tasks/027-gasless-user-transactions.md` for status and operator steps.

**Context.** C-005 requires that users never acquire, hold, or manage ETH.
The AGENT side is already gasless: Circle Gas Station sponsors the agent's
Circle SCA wallets (C-017 wave). The USER side is not — user writes come from
Privy wallets (embedded EOAs or external wallets), which pay their own ETH
gas on Base. Every user trade today silently assumes the user holds ETH.

**Options evaluated.**

**(a) Privy smart wallets (ERC-4337) + a sponsoring paymaster — CHOSEN.**
Grounded against the installed `@privy-io/react-auth@3.22.2` (not docs from
memory): the package ships a `./smart-wallets` entrypoint exporting
`SmartWalletsProvider` and `useSmartWallets`, whose `getClientForChain`
returns a permissionless-based `SmartAccountClient` wrapping the user's
**embedded** signer — `sendTransaction` submits a sponsored user operation
through the bundler + paymaster configured **per chain in the Privy
Dashboard** (the client optionally forwards a `paymasterContext` object).
The entrypoint needs the optional peer dep `permissionless` (now pinned
`0.2.57` in `client/package.json`). Paymaster choices that slot into the
dashboard's paymaster-URL field, in preference order:

1. **Circle Paymaster** (ERC-4337 verifying paymaster on Base) — gas paid
   in USDC, which matches the USDC-native platform posture (C-004) and the
   Circle stack already operating the agent side. Users would spend cents of
   USDC per trade rather than the operator sponsoring outright.
2. **A bundler provider's sponsoring paymaster** (Pimlico / Alchemy Gas
   Manager / Coinbase Developer Platform) — operator-funded sponsorship
   policy; simplest "user pays nothing at all" experience, with policy caps
   as the abuse rail.

The final pick is an **operator/dashboard decision**, not a code fork — the
client code is identical for both (that is much of why (a) wins).

Honest caveats, which are why the flag ships OFF:

- **Embedded wallets only.** Privy provisions smart wallets over the
  embedded signer. External-wallet logins (MetaMask, WalletConnect…) stay on
  the EOA path and keep paying their own gas. Acceptable: the "never touch
  ETH" persona is precisely the embedded-wallet (email/Google) user;
  external-wallet users self-custody by choice.
- **New address.** The smart account's address differs from the embedded
  EOA's. USDC balances, allowances, YES-token positions, and the
  deposit/receive surfaces all key on the active address — existing users
  with funds on the EOA need a one-time sweep, and portfolio/receive UI
  needs an address-reconciliation pass before the flag can default ON.
  Flag-ON behavior is self-consistent (trades, allowance checks, and
  position reads all go through the same smart-account address) but a user
  who traded before the flip would see their prior balances "missing".
- **Unverifiable offline.** Sponsorship requires a funded paymaster policy
  and dashboard config; no offline test can prove the end-to-end flow
  (C-006). The wired code path is verified by unit tests only.

**(b) Circle Modular Wallets (passkey SCA + Gas Station) for users —
REJECTED.** It would deliver the same gasless outcome, and it is the one
option that unifies user+agent sponsorship under Circle Gas Station. But it
directly conflicts with D-110 ("Privy stays for user custody"; Circle
user-facing wallets "explicitly out of scope for Phase 1 … revisit only if
Privy becomes a constraint"). Adopting it means replacing the login stack
(email/Google → passkey WebAuthn), running two user-wallet systems through a
migration, and rebuilding the Privy-keyed auth/session plumbing — a full
custody migration to solve a gas-sponsorship problem that (a) solves inside
the incumbent stack. Privy has not become a constraint; D-110's revisit
trigger has not fired.

**(c) Status quo + ETH funding UX — REJECTED.** A "top up ETH for network
fees" flow fails C-005 verbatim (users must acquire/hold/manage ETH) and
cannot be built without violating the chainless rule — funding UX has to
name ETH, gas, and a chain. It is the only option that is worse than doing
nothing, because it enshrines the problem in UI.

**Blocks:** C-006 (live verification), flag default-ON rollout.

**Non-goals:** changing the agent-side sponsorship (Circle Gas Station,
C-017); batching approve+trade into one user operation (a natural follow-up
once the path is live — the smart-account client supports call batching);
any chain- or gas-naming UI copy.

---

## D-112 — Launch chain: Base vs Arc mainnet (decision window)

**Status:** ⏳ OPEN — owner decides after **2026-09-17**. Base remains the
working assumption; Arc mainnet is a live alternative.

**What is PAUSED until the decision** (owner call, 2026-09-05):

- C-001 mainnet half (Circle LIVE entitlement chase, mainnet entity secret,
  Gas Station billing) — the testnet half stays done and valid either way.
- C-006 (both the interactive zero-ETH test and the full walkthrough).
- P9-013 real deployment (the fork rehearsal stands; it exercises scripts,
  not the chain choice).

**Pivot-cost inventory** (what an Arc launch would change — kept current so
the decision is priced, not guessed):

| Area                                                               | Base → Arc impact                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chain constants/registries (`chains.ts` ×2, tokens, RPC, explorer) | Config swap — the per-chain map shapes were kept schema-stable in the migration for exactly this                                                                                                                                |
| Uniswap v4                                                         | **No canonical deployment on Arc** — every pool stack becomes self-deployed (the DM stack already is; base-pair pools and the UniversalRouter/Permit2 swap path would need Arc equivalents or the PoolSwapTest-style periphery) |
| DM-112 routing                                                     | Trading API (Uniswap-hosted) is Base-only — base-pair routing collapses onto self-deployed stacks on Arc                                                                                                                        |
| Gas / gasless                                                      | Arc uses **USDC as native gas** — C-005's Privy+Pimlico work is Base-specific; on Arc the ETH problem doesn't exist (fees are USDC), so C-005/C-006 restate rather than port                                                    |
| Circle agent stack                                                 | Ports cleanly — DCW supports Arc blockchains natively (the June wallets were ARC-TESTNET); Gas Station/e2e re-run with Arc ids                                                                                                  |
| CCTP bridge / unified balance                                      | Arc-mainnet availability to be verified at decision time                                                                                                                                                                        |
| Chainless UI                                                       | Unaffected by design — no user-facing chain references exist                                                                                                                                                                    |

**Meanwhile:** work proceeds only on chain-agnostic phases (B7 trading page,
B9-005 execution engine, B10 E2Es, design-debt follow-ups). Nothing merged
before 2026-09-17 may hard-commit the chain beyond existing config.

---

## D-109 — Agent policies: the user's limits on the agent ✅ CLOSED 2026-09-12

**Decision.** The user's control over their agent is one policy row
(`agent_policies`, unique per user; defaults when absent), with every
value clamped by schema and written only by the authenticated user via
`PATCH /api/agent/policy` (task 057):

1. **Trading policy.** `status` (active / paused), `autoTradeEnabled`
   (honored only under `AGENT_MODE=autonomous`, D-114),
   `maxStakePerTradeUsd`, `riskLevel` (prompt preset), `allowedLeagues`
   (empty = all launch leagues).
2. **Hedge policy** (`config.hedge`): `maxSizeUsd` (clamps a hedge leg),
   `maxExposureUsd` (per-market ceiling after a buy), `minConfidenceBps`,
   `cooldownMinutes` (between executed hedges), `dailyBudgetUsd` (today's
   executed hedges counted at their strategy caps), `allowedMarketTypes`.
3. **Enforcement is code.** The trade simulation blocks on status, stake,
   league and exposure; the turn context reads the autonomous flag; the
   hedge executor (`hedgePolicyGate`) holds or clamps before the daily-cap
   ledger. The agent reads its policy (`mantua_get_policy`) and has no
   tool to change it — a prompt cannot widen the limits.

**Rejected.** A chat tool that edits the policy (A-012 forbids the agent
changing its own caps; the C-010 attestation pattern is for one bounded
raise, not policy). Budget from receipts (exact but a join per tick; the
cap-bound is honest and deterministic). Columns instead of the typed
`config.hedge` block (no migration needed; zod is the contract).

**Consequence.** `agent_policies` is live. The Portfolio → Agent tab hosts
the only editor. A paused policy stops unprompted hedges and every agent
trade; the kill switch remains the platform-wide stop above it.

## D-119 — Combos: a combo is a market ✅ CLOSED 2026-09-19

**Decision.** A combo (task 072, CB-001) is a conjunction market: a new
full-collateral market whose YES pays $1 if every leg's YES pays, created
through the existing `MarketFactory` with an id derived from the sorted
leg market ids (`computeComboMarketId`), priced by its own YES/USDC pool
under the Dynamic Market Hook, bought and sold with the same single
`PoolSwapTest` swap every game trade uses, and resolved by the existing
`Resolver` from the legs' on-chain outcomes. Legs are the YES sides of
existing moneyline markets; the ticket (`combos` / `combo_legs`) is the
user's record of one buy of that market.

**Reasoning.**

1. **The only construction that pays like a parlay with the deployed
   contracts.** A bundle of independent positions pays the sum of its
   winning legs (the holder keeps them), and sequencing legs by
   resolution time fails for same-slot games — the owner's own example.
   A conjunction token has the product payoff by definition.
2. **Everything else falls out.** One swap is CB-005; the hook's own
   `quoteFee` is CB-004's transparency standard; one token balance marked
   at one pool price is CB-008; `Resolver.resolve` is CB-007; the agent's
   trade path is CB-006. No batching, no Permit2, no new signer.
3. **No Solidity.** The factory takes any `bytes32` id, `resolve`
   accepts any market it created, `voidMarket` covers the all-void case,
   and `startsAt` = the latest leg kickoff keeps the 12 h backstop past
   every leg. Foundry is also unavailable in the build session, and code
   that cannot be compiled and tested is not shipped.
4. **Honest pricing.** Fair probability is the product of the legs'
   pool prices, disclosed as such; the pool quotes the price actually
   paid and the premium over fair is shown. Correlation is not modelled:
   two legs from one game or one team twice are refused in code
   (`combo-rules.ts`), never priced.
5. **Settlement follows the legs.** Each leg's result is stamped from its
   own resolution (criteria gate and dispute window already passed); the
   combo resolves through a dedicated authorization mint whose evidence
   is exactly those results. A lost leg settles the combo NO as soon as
   the resolver may freeze it (its `startsAt`); a void leg drops out; all
   void → INVALID, $0.50 a share as on any market (B4-005).

**Rejected.** A combo desk contract with a house reserve (a new audited
contract and a counterparty model, for a P2 feature). Sequential
"rolling" stakes (no payout to lock, impossible for simultaneous games).
A basket of independent legs called a combo (pays the sum, not the
product — the user would be misled). Pricing correlation with a model
(no source of truth; refusal is honest, a guessed haircut is not).

**Consequence.** Server: `server/src/lib/combos/` (rules, pricing, policy
gate, settlement rule, monitor, proposal, drift, on-chain plan/build,
store, quote, fill, tickets, runners), `computeComboMarketId`, migration
0024, `routes/combos.ts`, `routes/combos-trade.ts`, `routes/cron-combos.ts`,
the resolution cron's combo pass, the `combo` policy block, the
`mantua_build_combo` / `mantua_execute_combo` tools and the `combo`
preview kind. Client: `client/src/features/combos/` (builder, positions
section, limits form), `+ Combo` on every game row, the Combos nav entry.
Operator: `COMBO_MAX_LEGS`, `COMBO_MAX_STAKE_USDC`, `COMBO_MAX_OPEN_MARKETS`,
`COMBO_SEED_USDC`; the combo market creation and seeding ride the sync's
own `createMarketsOnChain`. Follow-ups: per-combo liquidity depth (a thin
combo pool trades wide — the premium line says so), correlation across
markets of one game once totals/spreads ship (DM-106), combo tickets on
the public performance ledger (Phase 13 reads `market_fills`).

## D-120 — Institutional custody: an institution is a segregated Circle wallet set ✅ CLOSED 2026-09-20

**Decision.** An institution (task 074, IC-001) is a Circle wallet set of
its own, created through the installed Developer-Controlled Wallets SDK
and pinned on the institution row. Every member's agent wallet is
created in that set, never in the retail set; a wallet outside it cannot
spend. The qualified custodian holding the institution's principal is
recorded, not integrated: its deposit addresses form the withdrawal
allowlist, verified by a second person, and a withdrawal at or above the
institution's threshold is approved by a second person. Institution-wide
per-trade and aggregate daily caps sit on top of each wallet's cap. All
of it is enforced at the three choke points money already passes —
`checkSpendingCap`, `sendFromAgentWallet`, `getOrCreateAgentWallet`.

**Why.** Circle exposes exactly one segregation primitive to this stack —
the wallet set — and it is the unit its per-set controls (Gas Station
policy, transaction screening) and balances attach to. Building on it
keeps the custody posture of C-009 (entity secret in the secrets manager,
Privy for people) and adds no key, dependency or contract.

**Alternatives rejected.**

- **Circle user-controlled / modular wallets for institutional users** —
  D-110's non-goal; a login-stack migration for no gain in segregation.
- **A custodian API integration (Fireblocks, BitGo, …)** — a second
  credential and a second custody model in the server for the
  institution's principal, which the custodian already governs; Mantua's
  job is the trading balance.
- **One shared institutional wallet** — loses per-member attribution and
  the existing per-wallet cap and ledger; per-member wallets in one set
  keep both.

**Owner items.** `MANTUA_OPS_KEY` for the operator routes; in the Circle
Console, a Gas Station policy for each institution's wallet set and
transaction screening on it.

## D-121 — Home page restructure: one front door, board-first when logged out ✅ CLOSED 2026-09-20

**Decision.** The standalone marketing `LandingPage` (task 075, HP-002)
is deleted; `/` resolves straight to the app's `home` route — the board
of today's games — for every visitor, logged in or not. A logged-out
visitor sees the board immediately, with no interstitial and no login
wall; the login gate stays exactly where it already was, at the point
of trade (B5-007), not in front of browsing. The landing page's footer
content that must keep working — the Documentation link, the social
channels, the copyright line, and the Privacy/Terms of Use/Market
Integrity links the Terms acceptance gate depends on (L-004/L-005) —
moves verbatim into a new footer on the home page; the marketing
content above it (hero art, demo video, feature grid, FAQ) is dropped,
recorded block-by-block in `docs/tasks/075-home-page-restructure.md`'s
content inventory.

**Why.** This is not a new behavior choice so much as a recorded one:
`home` already worked fully logged out before this change (proven by
`errors.spec.ts`'s pre-existing "logged out: browsing works and the
ticket asks to log in" test), reachable only via one extra click
through the landing page's "Launch App" button. Removing that click
makes the already-correct behavior the first thing every visitor sees,
and turns an implicit assumption into a decision with a test pinned to
it (the same spec, strengthened to assert no "Launch App" affordance
exists any more).

**Alternatives rejected.**

- **A gated shell at `/`** (board hidden behind a login wall) — rejected
  outright; it contradicts B5-007 (browsing is free) and would be a
  regression from the shipped, tested behavior one click away.
- **Keep a slimmed marketing page in front of home** — rejected; the
  owner's instruction is to delete the standalone page, not shrink it,
  and there is no launch requirement asking for marketing copy ahead of
  the product.

**Owner items.** None — no env var, no operator step. The marketing
assets (hero PNGs, demo video) are left in `client/public/assets/`
unreferenced, in case a future marketing surface wants them; they cost
nothing sitting there (static files, not bundled JS).

## D-118 — Mobile packaging: PWA first, native deferred ✅ CLOSED 2026-09-19

**Decision.** Mantua ships to phones as a Progressive Web App (task 071,
MX-007): a manifest with icons and home-screen shortcuts, a service worker
that caches the immutable build assets and the shell (never `/api/`), an
install offer that appears once earned and respects a dismissal, launch
routes (`?open=…`) that notifications and shortcuts land on, and Web Push
on the same origin. Native packaging (App Store / Play) is deferred until
app-store distribution is a growth need rather than a technical one.

**Reasoning.**

1. **Everything the phase needs, the PWA provides.** Installability,
   a full-screen shell, push notifications (Android; iOS 16.4+ once on the
   home screen), offline resilience, and a home-screen icon. Nothing in
   MX-001 … MX-009 requires a native API.
2. **One codebase, one release.** The trading flow, the ticket, the agent
   and the legal pages ship once; a native wrapper would add a second
   review pipeline, a second update cadence, and store policies for
   real-money prediction markets that are themselves an open legal
   question (L-004).
3. **Nothing is wasted later.** A native wrapper (TWA on Android, a thin
   WebView shell on iOS) wraps exactly this PWA; the manifest, the service
   worker, the launch routes and the push topics carry over unchanged.
4. **Speed is a bundle problem, not a packaging problem.** The measured
   cost on a mid-tier phone is the JavaScript on the critical path
   (`docs/design/mobile-benchmark.md`); a native shell would download the
   same bundle. The fix is lazy routes and vendor splits, done here, and
   an auth-provider decision for the remainder.

**Rejected.** React Native / a second client (duplicates the consumer
layer and every spec). Capacitor now (adds a build and a store submission
for no capability the phase needs; revisit when store presence matters).
Caching API reads in the service worker (a stale price shown as current is
worse than no price — R-005's banner is the honest offline state).

**Consequence.** `client/public/manifest.webmanifest`, `client/public/sw.js`,
`client/src/lib/register-sw.ts`, `client/src/features/pwa/`,
`client/src/lib/launch-route.ts`; the mobile browser suite runs the
production build and proves the install surface (`e2e/mobile/pwa.spec.ts`).
iOS users get the two-step "Share → Add to Home Screen" instruction in
place of the prompt, and push settings say when the home screen is the
prerequisite.

## D-107 — Social platform for agent posting ✅ CLOSED 2026-09-18 — SUPERSEDED by D-151 (2026-11-13)

**Decision.** X (Twitter) is the platform an agent posts to (task 070,
AE-001 … AE-006). The deployment holds **one** X developer app's consumer
key/secret and **one** account's access token/secret in server env
(`X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET`,
`X_ACCOUNT_HANDLE`); requests are signed with OAuth 1.0a over
`node:crypto`, pinned to X's published reference vector. An agent
"connects" by claiming a public handle and enabling posting; its posts go
out through the deployment's account with the agent's display name and
its public page in the text. With any credential missing, every post is
recorded as a dry run and nothing leaves the server.

**Why one account.** Per-agent accounts need an OAuth 2.0 PKCE flow, an
encrypted token store, revocation handling and a per-account rate
budget; none of that is required to prove the analyst layer, and a single
curated account is what an audience actually follows. The record of what
each agent said is kept per agent regardless (`social_posts`), so moving
an agent to its own account later changes the sender, not the history.

**What was NOT done.** The X login shared in the task prompt (a username
and password) was not used: the API cannot be driven by a password, and a
password pasted into a task tracker is a disclosed one. It is not stored
anywhere in the repository and should be rotated by the owner.

**Rejected.** A social SDK dependency (the need is one signed POST).
Posting without a lint (every post passes `compliance.ts` first). Letting
the model write free text for a post (posts are templates over data; the
model is not in the posting path at all).

**Consequence.** `GET /api/cron/social-posts` runs every fifteen minutes
from `.github/workflows/social-posts.yml`; the operator's only work is
the four credentials and the handle. Per-agent OAuth is the recorded next
step when an agent earns its own account.

## D-117 — Launch gate definition and what closes it ✅ CLOSED 2026-09-13

**Decision.** The launch gate is one ledger (`docs/tasks/launch-gate.md`,
rows G-001 … G-018) sourced from the roadmap's Phase 9 table, its "Launch
gate" / "Public launch gate" lists, B10-010, TD-005, and the open items in
the security sign-off. Three rules govern it (task 067):

1. **Proof at the layer that was missing.** The browser suite
   (`client/e2e/`, Playwright) drives the real client in Chromium against
   the shipped API wire shapes. Authentication is a shim aliased in only
   under `VITE_E2E_AUTH=shim`; the chain is a scripted JSON-RPC mock. It
   proves the UI and its contracts, not the chain — the chain is proven by
   the Foundry fork suite in CI and by the deployment-gated live run.
2. **Guards are asserted, not reviewed.** Security headers, the
   mutating-route guard audit, and the repository secret scan are tests
   that run on every PR; a new route or file that breaks the rule fails
   CI rather than waiting for a reviewer to notice.
3. **Owner-gated rows stay visible.** Counsel review, the dogfood window,
   the mainnet deploy and its funded E2E, the M-01 written acceptance,
   and the kill-switch rehearsal are listed 🟡 with the artifact prepared
   for each; none is marked done by the code.

**Rejected.** A Playwright run against a live backend and chain in CI
(needs funded wallets and a database per run; the fork suite already
covers the chain). A content-security policy on the SPA in this task
(the auth iframe and RPC hosts need an allowlist decided with the
provider; recorded as a follow-up in the review). Bumping the
authentication SDK to clear a transitive `ws` advisory (a major behaviour
change for one moderate-impact dependency; recorded, not taken).

**Consequence.** `npm run e2e` at the root runs the browser suite;
`.github/workflows/e2e.yml` runs it on every PR; the Terms carry a
version, and a user's acceptance of that version is recorded server-side
before the first trade.

## D-116 — Portfolio valuation sources ✅ CLOSED 2026-09-12

**Decision.** Nothing in a portfolio total is hardcoded (task 066):

1. **Market positions** are marked at the live pool price (`readMarketPositions`)
   and settled at par on resolution (`settleResolvedPositions`).
2. **Assets** are priced by `usd-pricing.ts`: Pyth first, the DefiLlama
   Coins feed as fallback, then the last cached value. Phase 13 (AN-001,
   owner-gated paid plan) migrates the fallback to CoinGecko; the
   portfolio-history chart moves with it.
3. **A $0 valuation is never silent.** The lenient contract still returns
   0 when every source fails — blanking the portfolio would be worse — but
   it counts `pricing.fallback_zero`, logs the symbol, and the alert policy
   raises `pricing_zero` (warn). Cap enforcement is unaffected: it uses the
   strict helpers that fail closed (C-019).

**Rejected.** Failing reads closed (a dead feed would hide the whole
portfolio). Client-side pricing (every USD figure comes from a server
read). Switching feeds now (a Phase 13 owner decision).

## D-115 — Unified Activity model ✅ CLOSED 2026-09-12

**Decision.** The user-facing timeline is one table, `activity`, with a
typed vocabulary and one status machine (task 062):

1. **Kinds and categories.** market_buy, market_sell, redeem,
   settlement, swap, liquidity_add, liquidity_remove, send, bridge,
   deposit, withdraw, gateway_deposit, gateway_spend, hedge,
   agent_research, agent_simulation, agent_recommendation, resolution —
   grouped as trade / liquidity / transfer / agent / settlement for the
   card's icon. Agent activity is therefore self-describing (PF-020).
2. **Fields.** tx hash, chain, market / pool / related position, asset,
   raw amount, USD value, actor (user | agent | system), status, a
   one-line summary and structured data (PF-016).
3. **Status.** `pending → completed | failed`, exactly once, guarded in
   SQL; terminal rows never move (PF-017). Circle sends enter pending
   keyed by the Circle tx id and gain the hash on completion.
4. **Beside, not instead.** Every write site keeps its ledger row
   (`portfolio_transactions`, `market_fills`, `market_positions`,
   `fiat_transfers`, the audit log) and adds a best-effort activity
   entry; `(tx_hash, kind)` uniqueness absorbs replays and the webhook /
   poll race.

**Rejected.** A read-time union of the ledgers (no pending state, no
attribution, seven vocabularies). Replacing `portfolio_transactions`
now (it backs `/api/portfolio`; retire it after the portfolio reads
activity). Deriving the timeline from the audit log (attempts and
refusals are not history).

**Consequence.** `GET /api/activity` serves one feed across the user's
id, their wallet and their agent wallet. The timeline UI (lane 064)
renders `txHash` through the neutral tx row only — no chain branding
(PF-018).

## D-114 — Agent execution protocol: modes, confirmation, and the x402 exemption ✅ CLOSED 2026-09-12

**Decision.** The chat agent's money-moving tools pass one execution gate
(`server/src/lib/agent/execution-gate.ts`, task 055). The LLM proposes; the
gate decides:

1. **A server-side mode the model cannot move.** `AGENT_MODE` is
   `disabled` (503), `simulation` (previews only; every execution refused),
   `user_testing` (default — "Always Ask") or `autonomous` (unprompted
   execution only when the user's own policy row also says
   `auto_trade_enabled`; a fresh executable simulation is still the entry
   ticket).
2. **Preview → the user's words → a server-minted id → a matching call.**
   In `user_testing` a market trade must first be simulated
   (`mantua_simulate_trade`: executable status, estimate, impact, fees,
   resulting position, wallet-policy and market-policy results) and any
   other money action previewed (`mantua_preview_action`). The turn context
   is computed BEFORE the model runs: if the user's own message explicitly
   confirms (`messageConfirmsAction` — hedges, questions and negations never
   do) while a preview is pending, the server mints a single-use, 5-minute
   confirmation id and tells the model. Execution must present that id with
   the preview's tool and arguments (hash-compared); market executions are
   re-simulated immediately before running and refused on material drift
   (price > 100 bps, output shrink > 1 %, market state, fee season, any
   policy going red). One id, one execution, whatever the outcome.
3. **x402 paid data is the agent's own operating spend.** `call_paid_service`
   is NOT gated: the agent has direct marketplace access by design (owner
   directive 2026-09-12) — a "confirm" per $0.01 stats lookup would defeat
   the analyst loop. Its bounds are code: `X402_MAX_CALL_USD` per call,
   `X402_DAILY_CAP_USD` per day, from the buyer wallet, audited per call.

**Rejected.** Model-declared consent (the model deciding the user agreed —
the same reason `messageAuthorizesForce` and `messageAttestsCapRaise` are
code). Client-side confirm modals as the control (the agent path is
server-signed; the seam must be server-side — the modal is UX, lane 060).
Per-tool confirmation flags in the prompt (the prompt is advice; the gate
is the rule). Gating x402 purchases (see 3).

**Consequence.** The "acts autonomously within the cap" posture is retired
from the prompt, the route, the client copy and `docs/architecture.md`.
`trade_market` is replaced by `mantua_simulate_trade` /
`mantua_execute_trade` / `mantua_sell_position`. The user-testing minimum
flow (A-043) exists server-side; the client renders the preview and the
confirmation as chat text until lane 060 gives it a card.

## D-113 — Live-sports reliability: transport, status, trade state ✅ CLOSED 2026-09-12

**Decision.** Phase 7's user-visible reliability rests on three shapes,
chosen for the platform as deployed (one Express function on Vercel,
Hobby-plan daily crons, a client that already speaks `text/event-stream`):

1. **Server-Sent Events, not a WebSocket, for the live market stream**
   (`GET /api/stream/live`, task 051). One connection per page carries the
   slate, live pool prices and the platform status — a snapshot on connect,
   deltas on change, 5 s ticks while a game is in play, heartbeats, `id:`
   on every frame with `Last-Event-ID`, and a deliberate `end` under the
   function's 300 s ceiling. The architecture doc's WebSocket grammar
   (subscribe by id, event_type-discriminated frames, snapshot-then-deltas,
   PING/PONG) is honored over SSE. Backpressure is a per-instance
   connection cap that sheds the next client to polling with 503 +
   `Retry-After`; hidden tabs disconnect.
2. **One status, computed once, from the enforcement points' own inputs.**
   `GET /api/status` (public, 5 s cache) derives `mode` / `reads` /
   `trading` and a banner message from per-league feed freshness, games in
   play, the kill switch (deploy-time OR runtime flag, one shared reader)
   and the provider breakers, using the same thresholds the trade gate
   (P-012) and the slate label use — so the banner and the refusal never
   disagree. The client renders it globally, plus "unreachable" and
   "offline" from its own connectivity; a live platform shows nothing.
3. **Trade state is chain-verified and persisted.** A signed trade enters a
   per-wallet pending register the moment its hash exists and leaves only
   when `GET /api/markets/trade/status` (receipt-derived: confirmed /
   failed / pending / unknown) says so. "Pending" is a state with an
   explorer link, never an error; "error" is reserved for pre-chain
   failures, with wallet rejection classified as benign.

**Also decided:** the game-time ingest cadence is a 5-minute GitHub
Actions schedule hitting the read-only `/api/cron/live-sync`, and
`IN_PLAY_FEED_MAX_AGE_MS` is 15 minutes (two missed ticks with drift).

**Rejected.** A WebSocket server (no long-lived process or pub/sub on the
current deployment; revisit if the API leaves the single function). A
server-side event bus (no shared process; per-instance ticks through a
short cache are the honest shape). Provider fetches on page load to keep
the feed fresh (the 041 rule; Sportradar trial is 1 QPS). Client-trusted
trade outcomes (the server reads the chain; the client's claim is never
believed for status or for fills).

**Consequence.** The board and league pages hold one stream each and poll
only when it is not open; positions/balances join the stream after R-007
makes their reads cheap. `/api/status` is the contract the load and chaos
drills (054) assert against. The runbook's §3 "no action usually required"
now has a user-visible banner behind it.

---

## What needs external input before any decision is final

| Decision | External input required                                                    |
| -------- | -------------------------------------------------------------------------- |
| D-003    | Engage audit firm; lock scope and timing                                   |
| D-011    | Pick the 3 (or 5) multisig signers                                         |
| D-012    | Engage crypto-native counsel; get written memo before fee collection ships |

Everything else can be locked by an internal call.

---

## Side note on PD-001

PD-001 in the v2 task list says "Fetch design files: `Mantua Prototype.html` + README." The design package we received contained only the HTML — no README. Two ways to resolve:

1. **Drop the README requirement** — the prototype HTML is self-describing for design-system extraction.
2. **Author a brief design notes doc** — capture any non-obvious constraints (responsive breakpoints, accessibility rules, chain-lock behavior) so design tokens have a written source.

Recommendation: Option 2, but only if any of those constraints actually exist. Otherwise the prototype is the spec.

---

_Last updated: 2026-09-12_

---

## D-122 — Jurisdictional posture and geofencing at Arc Mainnet launch ✅ CLOSED 2026-10-01

**Decision (owner, 2026-10-01, in session: "Counsel review, jurisdictional
posture, geofencing decision, then bump the version constants — signoff and
complete").**

1. **Eligibility is by user attestation, not by geofence.** Terms §1 already
   requires users to be 18+, not on a sanctions list, and not in a
   jurisdiction where trading event contracts is prohibited, and makes the
   user responsible for knowing that. No IP- or location-based block ships
   at launch; nothing in the product surfaces a restricted-territory list.
   This extends DM-108's "implied, not surfaced" posture from testnet to
   Arc Mainnet.
2. **Counsel review is signed off by the owner without an external memo.**
   D-012's recommendation (engage crypto-native counsel before fee
   collection) is not withdrawn; its engagement is **deferred** by owner
   decision. The counsel-review checklist in
   `docs/legal/TERMS-OF-SERVICE-DRAFT.md` stays in the file as the open
   questions for whenever counsel is engaged; the `[REVIEW: …]` markers stay
   in the drafts for the same reason.
3. **Version constants bumped to `2026-10-01`** (`TERMS_VERSION`,
   `PRIVACY_VERSION`, the page's `EFFECTIVE_DATE`, the e2e fixture) so every
   user re-accepts before their next trade. The Terms and Privacy text is
   unchanged; the re-ask records acceptance against the launch posture.

**Risks the owner accepts with this.** The product may be used from
jurisdictions where event contracts are restricted, with only the user's
attestation between the service and that use; the fee model goes live
without the money-transmission / exchange analysis D-012 described; a
forum/arbitration clause is still absent from the Terms. If any of these
change the owner's mind, the reversal is: engage counsel (D-012), add the
geofence the memo asks for, re-version.

**Owner items.** None beyond this record; the version bump ships in the
same change.

---

## D-123 — No fiat rails: Zero Hash dropped, funding is USDC on-chain ✅ CLOSED 2026-10-01

**Decision (owner, 2026-10-01, in session):** "We aren't going to use
Zero Hash for compliant account / funding / withdrawal infrastructure. The
goal is to make Mantua a genuinely onchain programmable sports market; I
would not introduce Zero Hash into the transaction path simply because it
provides regulated infrastructure."

**What this changes.**

- D-101 (Zero Hash selected as the fiat on/off-ramp) is **superseded**.
  F-001, F-002, F-003, F-004, F-006 and F-009 are dropped, not pending:
  no commercial agreement, no Cert credentials, no Plaid keys, no
  `fiat:e2e`. The fiat ledger `docs/tasks/036-fiat-rails-production-path.md`
  is closed as historical.
- Funding and withdrawal are the direct USDC path (F-008, shipped): a
  wallet transfer in, a wallet transfer out, on Arc. Circle's Gateway /
  CCTP bridging for a user arriving with USDC on another chain stays as
  built (C-wave); nothing fiat-shaped sits between the user and the
  market.
- F-005 (no chain vocabulary during deposit/withdraw) and F-007 (the
  compliance boundary note in `docs/architecture.md`) stay ✅ as written,
  re-read against a USDC-only product: there is no KYC/AML handoff because
  there is no ramp partner.

**Consequences to act on.**

1. **Code:** `FIAT_RAILS_MODE` stays `disabled` (its default); the Zero
   Hash / Plaid adapters and the `/api/fiat/*` routes remain dark. Their
   removal is a follow-up PR so the surface the audit record describes
   stays recognisable until then; `ZERO_HASH_*` / `PLAID_*` env vars are
   never set in production.
2. **Terms:** the shipped Terms (version `2026-10-01`) still describe
   "dollars via a connected bank account" converted by payments partners
   (Funding section). That text is now inaccurate and needs a counsel-free
   wording change plus a version bump — **owner to confirm** before the
   next re-ask, since every user re-accepts on a bump.
3. **Positioning:** the product is USDC-in, USDC-out. Anyone without USDC
   acquires it elsewhere; the app does not sell dollars.

**Why.** The owner's product thesis: a programmable on-chain market whose
transaction path is entirely on-chain. A regulated ramp in that path
would add a custodial, KYC-gated step the thesis rejects, for a capability
(dollar funding) the thesis does not require.

**Owner items.** Decide on the Terms wording change (consequence 2).

## D-124 — A quarterback on injured reserve counts as out; the injury cap is 2000 bps (2026-10-27)

**Context.** Cowboys at Eagles, Monday night: Kalshi 34%, Polymarket 33%,
the agent 47% for Philadelphia. Hurts had gone on IR that week with
DeVonta Smith and Michael Carter II out and Barkley questionable. The
estimator skipped every IR player on the theory that the record already
carries the absence, which is only true once games have been played
without him, and the whole injury report was capped at 900 bps, so even a
counted quarterback plus two starters could not move the side more than
nine points.

**Decision (owner).** A quarterback on IR is counted at the quarterback-out
weight (700 bps); other IR players stay uncounted. The injury cap rises to
2000 bps. The named weights join `ESTIMATOR_WEIGHTS`, so every forecast
after this change carries a new model version and the ledger shows the
two versions side by side; the rows that produced 47% keep the version
that produced them.

## D-125 — A lost confirmation on an agent trade is pending, and the same trade is refused for ten minutes (2026-10-29)

**Context.** The agent's chat trades went through the Circle execute path
without the durable ledger the strategy and combo paths use. If the
receipt poll timed out, the tool threw with nothing persisted: the
webhook finalizer could not resolve the transaction, no spend or timeline
or forecast row was written, and a retry (new simulate, new confirm)
created a second transaction. The user-signed path never had this gap.

**Decision (owner, "fix plz").** The chat swap is persisted pending before
the receipt wait as `kind: "agent_trade"`, and whichever path finalizes
it applies the spend, the timeline entry and the forecast fill exactly
once. A timeout is reported to the user as pending, never as a failure.
Before executing, the same trade (wallet, game, side, direction, amount)
submitted in the last ten minutes and still pending or already confirmed
is refused with a typed error the agent relays; a reverted trade may be
retried at once. Adding to a position with the identical amount inside
that window needs a different amount or a short wait — accepted.

## D-126 — The point-differential term ships off; no estimator weight changes without an out-of-sample win (2026-10-29)

**Context.** The owner's estimator brief (Task 079) asked for better
independent inputs and set a gate: promote nothing for being closer to
consensus, only for measured out-of-sample improvement. A season point
differential term was built behind `marginBpsPerPoint` and scored by the
results-only reconstruction, weights chosen on weeks 1–4 and judged on
weeks 5–7 of 2026. Every positive weight, at every shrinkage and record
weight tried, scored worse than the deployed estimator on the held-out
weeks; the best cases were a dead heat.

**Decision (owner's gate, applied).** The term stays in the code with
weight 0: present, tested, switchable, silent. The same rule applies to
every future weight: a change needs a better Brier on games it was not
tuned on, reported with its sample size, before it is enabled. Record and
form weights joined `ESTIMATOR_WEIGHTS` so they are subject to the same
test. Separating teams further needs data the catalog does not hold
(prior-season strength, quarterback quality, opponent-adjusted
efficiency) — each a sources decision for the owner before it is a model
change.

## D-127 — An absence the team has already played three finals without is not counted again (2026-10-30)

**Context.** The reliability brief flagged a double-counting risk: the
record and form terms already reflect games played without an injured
player, yet the injury term penalised every open listing by status alone.
D-124 had made the opposite correction for the week a quarterback goes on
injured reserve, when the record says nothing yet.

**Decision (owner's brief, applied).** Each injury carries its report date
and the number of finals the team has played since. At three or more it
is long-standing: listed with zero impact and the rationale "already in
the record", never counted again. Under three the existing rules apply,
including D-124's quarterback-on-IR weight. Every contribution is
reported per player (status, report date, games since, impact,
rationale). The rule is a correctness rule, not a tuned weight: it cannot
be back-tested because the ledger holds no injury history before
2026-10-29, and it is recorded as such. The model version changes.

## D-128 — Forecast cutoffs: observations at 24 h and 1 h before kickoff; 1 h is the primary benchmark (2026-11-02)

**Context.** The calibration brief asked for a canonical pregame cutoff.
The events table kept one book line and overwrote it, so "the market at
forecast time" did not exist.

**Decision (owner).** Every sportsbook quote is an append-only observation
with its own timestamp and raw prices. Two labelled snapshots per game:
the first inside 24 hours (early signal, later movement) and the first
inside 1 hour (the primary evaluation benchmark). The closing line is the
last observation before kickoff, decided at read time. Odds used in a
forecast are never later than the forecast's own timestamp.

## D-129 — No-vig method and odds sources: proportional normalization; ESPN live, nflverse closing; no paid provider (2026-11-02)

**Context.** The brief asked which feeds are available and legally usable
and which no-vig method to use.

**Decision (owner, Phase 1).** Proportional normalization of both
moneylines is the baseline (the method already tested in
`espn-odds.ts`); alternates may be added for sensitivity. Live
observations come from ESPN's scoreboard odds block (one named book per
game, close/open fields, pregame only). The historical benchmark is
nflverse's public `games.csv`: closing moneylines, no timestamps, no
opening prices; licence terms were not found at the repository URLs
checked and remain unverified — internal evaluation only until the owner
confirms. No paid odds provider is contacted or integrated without
approval.

## D-130 — No calibration weight is supported; the calibrated display stays off, and would be the market if enabled (2026-11-02)

**Context.** Phase 2 of the calibration brief scored the log-odds
shrinkage candidate (w in {0, 0.1, 0.2, 0.3, 0.5, 1}) chronologically out
of sample. On the 2026 replay with nflverse closing lines, w = 0 had the
best held-out Brier (0.2219) and the ordering toward the market was
monotonic; the ledger's own forecast-time pairs are below the 30-pair
floor. The brief's rule: recommend a weight only on out-of-sample
evidence, otherwise default the calibrated display to the market while
preserving the independent output.

**Decision (owner's rule, applied).** No weight is recommended. The flag
`CALIBRATED_FORECAST_WEIGHT` stays unset in production; if the owner turns
the calibrated display on it should be w = 0, labelled as the market. The
independent probability and the trade-fair probability are unchanged, and
nothing trades on a calibrated number. The grid re-evaluates itself as the
ledger grows; the answer is revisited when a 1-hour benchmark has ≥ 30
settled pairs or after the Phase 4 ablations.

## D-131 — No Phase 4 change promoted; the home discount is under-separation, not the venue weight; seeded Elo is the candidate to revisit (2026-11-03)

**Context.** The calibration brief's Phase 4 asked for one-change-at-a-time
ablations of home-field, record/streak, team rating and injuries, with
promotion only on out-of-sample improvement. On the 2026 replay, every
increase in home advantage closed the gap to the closing line and worsened
the held-out Brier while improving the train Brier; record-prior and form
variants moved the test score by under 0.001. An Elo rating seeded from
the previous season beat the deployed estimator on 2026 weeks 5–8 and
lost to it on 2025 weeks 5–18, where the deployed estimator matched the
closing line.

**Decision (owner's gate, applied).** Nothing is promoted. The home
discount is attributed to a model that under-separates teams, not to the
venue weight; matching the market by raising it would be fitting the
market, which the brief forbids. The seeded Elo is recorded as the
strongest preseason-prior candidate and is re-run when a third season is
available. Phase 3's CLV and trade simulation report in separate sections
from accuracy, executable only, with assumptions and a disclaimer; nothing
in them is or implies an executed trade.

## D-132 — The quarterback injury weight belongs to the starter; unknown starter keeps the weight only for out/doubtful/IR (2026-11-03)

**Context.** Bears at Seahawks: Drew Lock, a backup listed questionable,
cost Seattle the quarterback-questionable weight (250 bps) because every
quarterback on the report was treated as the starter. The roster carries
no starter flag; the provider's season stats carry passing volume for
quarterbacks who have played.

**Decision (owner, "fix the three pipeline issues").** The starter is the
team's quarterback with the most passing volume on file; when none has
any, the answer is unknown. The quarterback weight applies to the starter;
a known backup counts as an ordinary player; when unknown, an
out/doubtful/IR quarterback keeps the weight (D-124's case) and a
questionable one counts as a player. Alongside: the first report date
carries across note-only changes so D-127's long-standing rule can fire,
and preseason finals are excluded from every record-derived input
(events now store the feed's season type). No weight values changed.

## D-133 — Team-strength candidates stay offline; shadow-mode Elo proposed, nothing enabled (2026-11-03)

**Context.** Task 085 built two market-independent team-strength
candidates (a seeded, regressed Elo and an opponent-adjusted efficiency
model on nflverse EPA) and replayed them chronologically: train 2024,
select 2025, one evaluation on 2026 weeks 1–8. Elo beat the legacy
independent model by 0.0137 Brier on the holdout with a bootstrap interval
through zero, and matched it on 2025; the efficiency model was better in
2026 and worse in 2025. The preseason prior is the only component whose
ablation interval excludes zero. Both candidates placed Seattle at 61–62%
for Bears at Seahawks from pregame data alone.

**Decision (owner's gate, applied).** No candidate is enabled. The flag
`TEAM_STRENGTH_MODEL_ENABLED` stays unset; the independent probability,
trade-fair probability, pricing and trading are unchanged. Proposed for
the owner's approval: shadow-mode Elo written to the ledger under its own
source so it is scored against outcomes and the 1-hour line through the
rest of 2026; the efficiency candidate waits on a play-by-play source
decision. Promotion requires a consistent, material out-of-sample
improvement beyond uncertainty across seasons.

## D-134 — Elo runs in shadow mode; legacy stays the production baseline; promotion criteria fixed before the sample (2026-11-03)

**Context.** Tasks 085–086 showed a seeded, regressed Elo never worse
than the legacy independent model across 2024–2026 and better in two of
three seasons, with the mechanism attributed to favourite underestimation
from under-separated teams rather than venue. The owner's conditions for
any activation: shadow first, immutable pre-kickoff forecasts with
lineage, calibration monitoring, disagreement analysis against the
closing market, and acceptance thresholds set before the next sample is
examined.

**Decision (owner).** Elo runs in shadow mode behind
`TEAM_STRENGTH_MODEL_ENABLED=1`: at the 24 h and 1 h checkpoints the live
tick appends a `shadow_elo` ledger row per NFL game with the model
version, ratings, seed provenance, finals used, the feed's line and the
raw odds. The legacy model remains the production baseline; nothing
user-facing, no pool price and no trade decision reads a shadow row. The
calibration report pairs shadow with legacy game by game and prints the
predeclared criteria (`promotion-criteria.ts` v2026-11-03.1): ≥ 120
paired settled games, Brier better by ≥ 0.005 with a 95% interval
excluding zero, log loss no worse, no subgroup worse by > 0.01, calibration
error no worse. Promotion is a separate decision taken only when every
criterion holds; the thresholds are not changed after seeing results. The
Task 086 leakage sentinel is a positive control, not a proof; lineage is
the two timestamped inputs the snapshot records.

**Amendment (owner, 2026-11-05, Task 106; investigation §5.4 option
(a)).** Criteria version `2026-11-05.1`: every threshold of
`2026-11-03.1` is kept and the sample is read at two pre-declared looks.
The first, at 120 paired settled games, is a checkpoint — the criteria
are printed, nothing is decided. The second, at 260 (about the end of
2027 week 8), decides: an all-met result there proposes promotion, which
remains a separate approval. Reason: at n = 120 the interval criterion
clears zero only for an improvement of about 0.0166 (per-game SD 0.093,
Tasks 085/086), three times criterion 2's 0.005, so a decision there
would mostly be a decision not to promote on noise. Chosen before the
first paired game settled (the first candidate, Jaguars at Ravens,
kicks off 2026-11-06 01:15 UTC). The report carries `look` and
`promotable` beside `allMet`.

## D-135 — The shadow report judges promotion twice: on every pair and on equal-information pairs; alignment windows declared before the sample (2026-11-04)

**Context.** The P0 readiness assessment (`docs/audits/2026-11-04-p0-readiness-assessment.md`)
and the pairing investigation (`docs/audits/2026-11-04-forecast-pairing-investigation.md`)
found that legacy forecast rows are written only on demand (page, analyst,
agent scan, proposal), never on a schedule, while shadow Elo rows land at
fixed checkpoints; that the pairing compares views formed at different
times; and that the estimators' inputs move differently through the week
(injuries and records for legacy, nothing for Elo between finals), so a
stale legacy view is a comparison under unequal information, biased one
way. Separately, the gate's "95% interval excludes zero" at n = 120 needs
an observed improvement of ≈ 0.0166 (per-game SD ≈ 0.093 from Tasks
085/086), three times criterion 2's 0.005.

**Decision (owner).** Approve Step 0 only: the report measures alignment
and judges the predeclared criteria a second time on aligned pairs. The
windows — t24 ± 6 h, t1 ± 2 h, either direction — are declared now, while
no paired game has settled, under `ALIGNMENT_WINDOWS_VERSION
2026-11-04.1`. The existing best-available block stays; both blocks run
through one `evaluatePromotion`. No ledger writes change. Step 1 (a
scheduled legacy checkpoint row, kept out of the edge qualifier's
calibration count and autonomy readiness) waits for the first game week's
alignment read. The §5.4 choice on the gate's own criteria is still open
and must be taken, versioned, before the first paired game settles.

## D-136 — A closing reference is pre-kickoff by construction: written only from pre-kickoff data, and dropped at read time when it was not (2026-11-04)

**Context.** `captureClosingLines` writes each market's closing book line
and pool price at the first live tick inside a window of five minutes
before to fifteen minutes after kickoff (the grace window exists so a
missed pre-kickoff tick still captures a reference). Inside the
post-kickoff part of the window it recorded the feed's line at that tick,
which on ESPN can already be an in-game line, and the pool's latest
capture, which could also be post-kickoff. The P0 readiness assessment
(P0.3-12) flagged this as look-ahead in closing-line value and in the
shadow report's disagreement bands; `closing_captured_at` made the rows
identifiable.

**Decision (owner, Task 089).** The grace window stays, the data does not:
at or after kickoff the book line is the last pre-kickoff sportsbook
observation or nothing, never the feed's current line, and the pool price
is the last capture stamped before kickoff. At read time any stored
closing reference captured at or after kickoff is dropped, the record is
flagged, the side is filled from the last pre-kickoff observation (the
Task 081 rule for market-less games), and the calibration report's totals
count the affected rows. Ledger rows are not rewritten; the cutoff is
enforced at both ends so history and future obey the same rule.

## D-137 — The calibration report scores the legacy model on legacy rows only; shadow rows are counted, then scored in their own section (2026-11-04)

**Context.** Task 087 writes shadow Elo forecasts to the same `forecasts`
table as the legacy model's views, under `source = shadow_elo` and
`action = no_trade`. `buildCalibrationReport` passed every row to the
legacy slices, the home-gap pairing, closing-line value, the trade
simulation, HITL and the autonomy rules, so once shadow collection ran
the legacy numbers would have mixed two models and the home-gap "latest
pregame view" per game would often have been the shadow t1 row. Found
while building the Task 090 scorecard fixture.

**Decision (owner, Task 090).** The legacy sections read only non-shadow
rows; the shadow section reads all rows and pairs them as before;
`totals.shadowRows` reports the split. The scorecard renders the two in
separate sections and never combines them. The edge qualifier's
calibration count was already filtered by legacy model version and is
unchanged.

## D-138 — The historical trade simulation prices fills on the pool's own curve, with the hook's fee on the gross input; forecast accuracy, simulated returns and realized P&L stay separate (2026-11-04)

**Context.** Roadmap P1.4. The Task 083 simulator charged slippage as a
flat 0.5 × stake / depth in probability points and subtracted a fee
fraction from the probability gap. Mantua's market pools are full-range
constant-product positions whose value depth is 2·L·√p, so a buy of net
USDC n fills at an average price p·(1 + 2n/D); the hook takes
rate × (1 − p) of the gross input first (D-105). The flat charge
understated impact by half at p = 0.5 and by two thirds at p = 0.75
(`docs/audits/2026-11-04-trade-simulator-audit.md`).

**Decision (owner's blanket authorisation, Task 094).** The simulation
fills on the curve, applies the ceiling fee on the gross input at the
pre-trade price, and measures the edge against the all-in cost per
contract; the fill model is named in the assumptions
(`constant-product-full-range-v1`) so a later change is visible as one.
It stays a simulation: never executed, read only by the calibration
report and the scorecard, printed under its own heading apart from
forecast accuracy and from the chain-derived ledger's realized P&L. Quote
age, the opposing pool's quote and external-fill status are recorded as
gaps, not patched.

## D-139 — External venue prices: Kalshi rejected on its terms; Polymarket permitted for an internal evaluation ledger, with conditions, on the owner's reading of the full Terms of Use (2026-11-04; owner's position 2026-11-05)

**Context.** Roadmap P1.1 / P1.3 evaluation
(`docs/audits/2026-11-04-market-data-providers.md`). Both Kalshi and
Polymarket carry NFL game-winner markets with timestamped quotes and a
history endpoint, which is the technical fit the roadmap wants for a
second, tradeable benchmark beside the sportsbook line. Kalshi's
Developer Agreement v1.1 and Data Terms of Use, read in full, prohibit
storing or caching API data except for one's own trading, benchmarking,
sharing with third parties, and any machine-learning use without written
authorization. Polymarket's Terms of Use (effective 2026-08-11) were seen
only in excerpts; they bar scraping and redistribution and target
professional capital-markets entities. PMXT is a unification library
that changes none of this; SG Tips is aggregate-only; Probalytics is paid
history with unread terms and a Kalshi half under Kalshi's licence.

**Decision (owner's blanket authorisation, Task 096).** Kalshi: reject
until written authorization exists. Polymarket: adapt conditionally — the
owner reads the full Terms of Use and records here whether an internal,
non-redistributed evaluation ledger built from the documented public
endpoints is permitted; only then may a one-venue, read-only proof of
concept (P1.2) write `t24` / `t1` quotes into `market_observations` under
its own source, flagged, never shown as executable. PMXT and SG Tips:
reject as dependencies. Probalytics: defer, Polymarket half only. No
venue quote enters the repository or the database before the position
above is recorded.

**Draft reading, 2026-11-05 (Task 097, full text; pending the owner's
sign-off).** `docs/audits/2026-11-05-polymarket-terms-reading.md` now
reads the whole Terms of Use (effective 2026-08-11), the geoblock list
it incorporates, the published rate limits, the builder program and the
two secondary pages, with every clause quoted verbatim under its rendered
section number. No separate API or data terms exist. Three of the four
clauses the excerpt-based draft left open are closed by the full text:
the § 5.1 licence grants "use, copy, and distribute in connection with
such use", so storing a quote is a licensed copy; "personal" is granted
to "you […] on behalf of an entity", so an entity's internal use is
inside the grant; and the Terms contain no storing, caching, commercial-
use, training or benchmarking restriction for a licensee at large. The
fourth survived and sharpened: the § 4.2 data clause bars _all_ access to
Data by a "Capital Market Client", a class defined by example that
includes "financial technology companies" and "exchanges", and whether
Mantua is one cannot be settled from the text. A second, smaller doubt is
whether the robots-and-extraction-tools bullet reaches documented API
calls. Draft position: permitted on the text for a party that is not a
Capital Market Client, with conditions (internal only, no venue quote on
any public surface, read-only, no wallet, re-read on each new effective
date); needs counsel or Polymarket's written answer on the one open
question, which a note to `hello@polymarket.com` would settle. The
position recorded here remains unchanged — nothing enters the ledger —
until the owner signs off and writes the final line below.

**Owner's position, 2026-11-05 (Task 099).** Asked whether an internal,
non-redistributed evaluation ledger that calls the documented public
Gamma / CLOB endpoints, not scraping, and stores `t24` / `t1` quotes in
Mantua's own database for benchmarking its forecaster falls inside
Polymarket's Terms of Use licence, the owner answered **yes**. The
position is therefore **permitted, with conditions**: the six conditions
in § 5 of the reading apply in full (documented endpoints only with an
honest `User-Agent`; internal use only, with no venue quote on any public
surface as a price or probability series; no sale, sublicence or
redistribution; read-only, no wallet, no orders, nothing from a
Restricted Jurisdiction; the Terms' effective date recorded with each
batch and the reading repeated when it changes; a clean stop and
quarantine if Polymarket objects). The owner resolved the one open
question — whether Mantua is a "Capital Market Client" under § 4.2 — on
their own reading; no written answer from Polymarket and no counsel
opinion were obtained, and the reading's note that either would be the
stronger footing stands as a recommendation the owner may still take up.
Effect: the precondition on roadmap P1.2 is met. A one-venue, read-only
proof of concept may now write Polymarket `t24` / `t1` quotes into
`market_observations` under its own source, flagged, never shown as
executable, subject to the conditions above; it is a separate task with
its own design decision. Kalshi, PMXT, SG Tips and Probalytics are
unchanged from the decision of 2026-11-04.

## D-140 — The Polymarket evaluation ledger lives in its own table, behind its own flag, at the shadow ledger's checkpoints (2026-11-05)

**Context.** D-139 permits a one-venue, read-only evaluation ledger and
says it "may write `t24` / `t1` quotes into `market_observations` under
its own source". Task 100 builds it. Reading the table's consumers before
writing showed that none of them filters by source: `observationState`
(which decides the next sportsbook label), `closingObservation`, and
`settleFromFinals` behind `/api/calibration` all select by event id
alone. A Polymarket row in that table would therefore be chosen as the
sportsbook "closing line" on a public surface and would shift which
label the next sportsbook observation gets — the first breaks D-139's
condition 2 outright, the second corrupts the Task 081 ledger.

**Decision (owner's "start the proof of concept", 2026-11-05).**

1. **Own table.** Venue quotes go to `venue_observations`
   (`0036_venue_observations.sql`), not `market_observations`. Isolation
   is structural: no existing reader can see a venue row, and a future
   reader has to opt in by name. The deviation from D-139's wording is
   recorded here; its intent ("under its own source, flagged, never shown
   as executable") is kept and strengthened.
2. **Own flag, off by default.** `POLYMARKET_OBSERVATIONS_ENABLED=1`
   runs the venue read inside the live tick, NFL only, never on delayed
   data, every failure caught; unset or "0" makes no venue request at
   all, which is the clean stop D-139 condition 6 asks for. Enabling it in
   production is the owner's call after merge.
3. **The shadow ledger's checkpoints.** `t24` is the first tick inside
   24 h of kickoff, `t1` the first inside 1 h — `checkpointFor` from
   `shadow-elo.ts`, reused, so the venue quote, the shadow forecast and
   the sportsbook observation of a game are taken at the same moments and
   can be paired later without re-alignment.
4. **One documented read, parsed defensively.** Gamma
   `GET /events?slug=nfl-{away}-{home}-{YYYY-MM-DD}` (US-Eastern date — _corrected 2026-11-07: the venue dates the slug by the **UTC** day of kickoff; the first live checkpoint, Thursday 2026-11-05 ET, matched nothing under the Eastern date and exists as `nfl-jax-bal-2026-11-06`; the builder now uses UTC_ —
   canonical abbreviations mapped to the venue's codes in one alias map).
   The game-winner market is the one the venue labels `moneyline`, or the
   single two-way market naming both teams; the home side is found by
   team name in either order. Any other shape is a counted miss, never a
   guessed price. The quote recorded is the venue's posted outcome price
   for each side, in bps, with the raw fields kept in provenance.
5. **Every row carries the Terms' effective date** (`2026-08-11`) and a
   nullable `quarantined_at`; quarantine marks, never deletes.
6. **Nothing reads the table.** The cron response reports counts only.
   The internal benchmark that will pair these rows with Mantua's
   forecasts is a separate task and must never surface a venue price.

**Alternatives rejected.** Writing into `market_observations` with
source filters added to its three readers (isolation by discipline, one
forgotten filter from a licence breach); a separate cron route (needs a
new external job the owner would have to create); fetching through the
CLOB midpoint as well (a second request per game for no decision the
proof of concept makes).

## D-141 — The venue benchmark is operator-only and reports comparison statistics, never a venue level (2026-11-05)

**Context.** D-140 item 6 left the benchmark that reads
`venue_observations` to its own task. D-139 condition 2 says venue quotes
never appear on any public surface as a price or probability series, and
"only comparison statistics about Mantua's own forecaster may be derived
from them". Task 101 builds the benchmark inside that line.

**Decision (owner's "start the benchmark task", 2026-11-05).**

1. **Pairing.** For each checkpoint (`t24`, `t1`) the venue quote is
   paired with three of Mantua's subjects on settled games, home
   perspective: the legacy model's latest pregame view (as the home-gap
   and shadow reports define it), the shadow Elo row at the **same**
   checkpoint (not the latest row; Task 088 showed the alignment matters),
   and the earliest sportsbook `t24` / `t1` observation per game across
   feeds. Quarantined venue rows are counted in coverage and excluded
   from every pair.
2. **What is reported.** Per subject and checkpoint: paired count, the
   subject's own Brier and log loss, the mean per-game Brier difference
   (subject − venue) with the shadow report's seeded bootstrap 95%
   interval, the mean absolute probability gap, and the share of pairs
   where both favour the same team. No venue Brier on its own, no venue
   probability, no per-game rows. A test serialises the report and
   asserts no venue price is in it; the report carries a `disclosure`
   line saying the same.
3. **Where it lives.** `GET /api/ops/venue-benchmark` behind
   `MANTUA_OPS_KEY` (`requireOpsAuth`), and `npm run benchmark:venue`,
   which renders the JSON as Markdown to stdout for the operator. Nothing
   is added to `/api/calibration`, its CSV or the committed scorecards.
4. **Shared, not copied.** The pair scorer and bootstrap are exported
   from `shadow-report.ts` and reused, so the venue benchmark and the
   shadow report score the same way.

**Alternatives rejected.** Adding a `venue` section to `/api/calibration`
(public; even aggregate venue Brier is a statistic about the venue, not
about Mantua's forecaster, and the surface is cached and served to
anyone); writing the Markdown into `docs/scorecards/` by default (the
scorecards are the public record; a venue comparison can be quoted there
by hand if the owner chooses); pairing the shadow model's latest row
regardless of checkpoint (simpler, but it compares views formed at
different times).

## D-142 — The legacy estimator is written on the shadow schedule, under its own source, and counts toward no gate (2026-11-05)

**Context.** Task 087 writes the shadow Elo forecast on a schedule (first
live tick inside 24 h and inside 1 h of kickoff); the legacy model's
ledger rows were written only when a user, the analyst or an agent scan
asked for a view. The promotion gate's pairing therefore compared a
scheduled number with whatever legacy view traffic had produced, often
days earlier (`docs/audits/2026-11-04-forecast-pairing-investigation.md`
§3–§4), and the 120-game sample was set by activity, not by the
pipeline. Step 0 (Task 088, D-135) made the gap measurable; Step 1 was
designed in §6 and approved by the owner on 2026-11-05.

**Decision (Task 103).** At the tick that writes a shadow row for a
(game, checkpoint), the live sync also runs the deterministic legacy
estimator once for the home side and appends its view under a new
ledger source `checkpoint`, with the checkpoint and hours to kickoff in
the snapshot. The shadow pairing prefers the same-(game, checkpoint)
`checkpoint` row and falls back to the latest legacy view of any source.
`checkpoint` rows are evaluation rows: with `shadow_elo` they form
`EVALUATION_SOURCES`, excluded from every legacy section of
`/api/calibration` (`all`, slices, `homeGap`, `clv`, simulation, `hitl`,
`readiness`) and from the edge qualifier's 30-settled calibration count,
so a research write can never move a trading gate (investigation §7,
question 2: "no"). Counted in `totals.checkpointRows`. No new flag (the
two recorders are enabled together by `TEAM_STRENGTH_MODEL_ENABLED`), no
migration, nothing user-facing or traded changes. Cost: at most one
estimator run per (game, checkpoint), on ticks that already touch
Postgres. The venue benchmark's "legacy" subject (D-141) reads
non-shadow rows and therefore now sees `checkpoint` rows as the legacy
forecaster's view, which is the intended meaning.

## D-143 — The public agent page carries a forecast record beside the trading ledger: the owner's rows, the calibration report's scoring, no outcome filter (2026-11-06)

**Context.** Roadmap P2.3 asks that users can independently interpret an
agent's track record, including losses, limitations and execution mode.
Task 070 gives the public page the trading half, derived from
chain-verified fills. The forecast ledger (Task 081) holds every
probability the agent, the analyst and the page formed, keyed by the
owner's user id, and the calibration report already defines how such
rows are scored.

**Decision (owner, Task 107).** `GET /api/agents/:handle` carries a
`forecasts` block computed from the owner's ledger rows by the same
functions the calibration report uses: unique views, settled pregame
only, Brier and log loss for the agent and for the sportsbook reference
at forecast time, the paired difference with the smallest gap a 95%
interval could clear at that n, calibration bins, outcomes including
losses, and provenance (model versions, sources, actions). Evaluation
rows (`shadow_elo`, `checkpoint`) are excluded. The block is rendered
apart from the ledger under a title that says it is not a trading
record; the reference gap is shown without direction while it sits
inside the noise floor; and generated sentences state the sample size,
the untradeable reference, the excluded post-kickoff rows and that
nothing is filtered by outcome. The route gains no parameter.

## D-144 — The confidence measure is a read, not a correction: three reads on the legacy views and a temperature candidate scored out of sample (2026-11-07)

**Context.** The owner's post-mortems since 2026-11-02 report the same
miss direction: big favourites shaded down, big underdogs up, the market
sharper almost every time. The 2026-11-05 scorecard's band table shows
the shape on 17 games (predictions below 50% ran high, above 50% ran
low). The Task 082 shrinkage grid already scores pulling the model toward
the market; it does not say whether the model is timid relative to
reality.

**Decision (owner, Task 108).** `/api/calibration.confidence` and
scorecard section 3b carry, on the settled pregame legacy views: the
paired extremity difference against the sportsbook reference with a
bootstrap interval and the share of views where the model is nearer
50%; the slope of logit(model) on logit(market); the outcome slope of a
logistic fit for the model (with interval) and for the reference; and a
temperature grid (τ on the model's log-odds) scored on the Task 082
split rule, recommending a τ only when the held-out half holds at least
30 views and it beats τ = 1 there. Nothing in production reads it. A
confirmed direction beyond noise is the input to a separate, versioned
estimator change with the owner's approval, not a change made here.

## D-145 — Paper trading is a core workflow, in its own tables: wallet-snapshot capital with a $100 floor, fills from the pool's quoter where a market exists and the reference line where none does, the market's own window and settlement, agent paper trades under a policy block (2026-11-07)

**Context.** The owner's 2026-11-07 proposal: research → paper trade → real
trade → track, with paper trading referencing the wallet balance without
spending or locking funds, agents paper trading under explicit limits, and
nine product rules. Mantua had the pricing and settlement inputs (the
forecast ledger, the agent ledger's simulated block, the historical trade
simulator, `mantua_simulate_trade`) but no portfolio a user holds and
watches settle. The proposal left open the starting capital when the wallet
is empty, how to price a fill where no pool exists (none does onchain yet),
and how the paper record relates to the forecast ledger.

**Decision (owner's rules; Task 109).** (1) Paper portfolios, positions and
fills live in their own tables, routes, sections and cards; no paper row
ever enters `market_fills`, `portfolio_transactions`, the activity trade
kinds, the agent ledger or the forecast ledger — the "never mixed" rule is
structural. (2) Starting capital is a snapshot of the wallet's USDC at
creation, never re-synced, with a $100 floor when the wallet holds less
(labelled); a reset is deliberate, audited, and keeps the old portfolio as
history. (3) A fill is priced by the real quoter and the hook's fee for the
exact input when a Mantua market exists (`fillSource: pool`, real depth and
impact); otherwise by the sportsbook-derived reference line with the hook's
ceiling fee (70 bps × (1 − p) of the gross) and no price impact
(`fillSource: reference`), the Task 094 simulator's choice, stored on every
fill and shown wherever a fill is. (4) Paper trades follow the market's own
window — before and during the game, closed on final/void and 12 h after
kickoff — and settle from the canonical final (win 1, loss 0, tie or
postponed or cancelled 0.50), on the live-sync tick and on read. (5) The
agent paper trades through a tool that is not a money tool (no
confirmation), bounded in code by a `paper` block in the user's policy
(on/off, per-trade, daily budget; defaults on / $25 / $100), with a required
thesis and its own probability recorded; `agent_paper_trade` is audited.
(6) A paper fill never converts: "Trade for real" opens the real ticket
with the side and amount for a fresh quote and the existing Confirm. (7) The
paper record scores its own Brier from the agent's recorded probability on
settled paper positions rather than writing to the forecast ledger, whose
sources and actions the calibration report fixes. (8) NFL only; moneyline
sides only; no scheduled, unprompted agent paper loop in this version.

**Consequence.** Phase 20 (P1) in `docs/tasks/v2-roadmap.md`; migration
0037; `/api/paper/*`; the Real trade | Paper trade toggle on the ticket; the
paper section on the profile; two agent tools. Production today has no
onchain market, so every early fill is a reference fill and says so; when
pools exist the same code uses the real quoter. The autonomous paper loop
(milestone 4's scheduled half) waits on a sample of recorded theses.

## D-146 — Structured sports intelligence responses: the hierarchy lives in tested code and cards, a gap is a research priority, game states stay apart, and nothing unverified is guessed (2026-11-08)

**Context.** The owner's structured-responses spec asks that slate analysis
and matchup research read like a sports market intelligence assistant
rather than a forecasting log: conclusion first, like-for-like
comparisons, uncertainty shown, game states separated, a clear next step,
no invented data. The chat renders text through a minimal rich-text pass
(no headings or tables), so the hierarchy could not be markdown.

**Decision (owner's spec; Task 110).** (1) The structure is built by two
pure server modules from what `mantua_analyze_market` already computes —
a slate builder behind `mantua_slate_intelligence` and a `brief` block on
every analysis — and rendered as cards with contextual follow-up chips;
the system prompt tells the model to write the bottom line and the
reasoning, not to restate the card. (2) Research priority weighs the gap
by the estimate's confidence and data completeness; the assessment
vocabulary is Audit forecast (≥ 20 points), Research further, Monitor,
Paper trade (matchup only: a material gap on complete data with
confidence above low) and Pass — never "bet"; a gap is never presented as
an edge or expected value. (3) Live and completed games are listed apart
and never ranked against a pregame line. (4) Moneyline, spread, total,
line movement and injury details the feed did not carry are marked
unavailable; key factors carry a confirmed / model / unverified state;
hypotheses are labelled as such. (5) Confidence and data quality are
separate fields; the calibration note states the settled sample and the
D-144 favourite-shading read. (6) Paper trading is the only simulated next
step offered; a real trade is offered only when a Mantua market is open,
through the unchanged confirmation protocol. (7) The estimator, its
weights, the forecast ledger's sources and actions, and the shadow-model
promotion rules do not change.

**Consequence.** Roadmap D-009 under Phase 11; the slate tool is also a
runner for the logged-out analyst; starter prompts 1 and 6 route through
it. Production has no open Mantua market, so every slate row is a
sportsbook reference comparison and the bottom line says so.

## D-147 — Slate questions stay one call: kickoff filters and Polymarket ride on the slate tool, kickoffs are quoted on the Eastern clock, one assessment vocabulary, and unpayable marketplace rails are marked before any call (2026-11-08)

**Context.** The agent's answer to "Analyze today's games that start after
4pm EST and compare them against Polymarket" bypassed the Task 110 slate
card (the tool had no kickoff filter), mislabelled the 4 PM kickoffs after
converting UTC itself, spent four steps failing to pay a Base-only
Polymarket service from the Arc buyer wallet, and offered no next step.
The slate and the brief also disagreed on the label for a twenty-point
gap. Polymarket's own Gamma API is public and free.

**Decision (owner, Task 111).** (1) `mantua_slate_intelligence` takes
`kickoffAfter` / `kickoffBefore` (Eastern clocks) and `includePolymarket`;
a slate question narrowed by time or compared against Polymarket is still
one call and one card, never one analysis per game. (2) Every schedule row
carries `kickoffEastern`; the model quotes it and never converts
`startsAt`. (3) The assessment vocabulary is one: ≥ 20 points is "Audit
forecast" on the slate and on the brief; in the brief a material gap (≥ 8)
on low confidence or incomplete data is "Research further", not Monitor.
(4) Polymarket prices are read free from the Gamma API by a pure module;
the slate table shows Polymarket's price for the SAME team and the gap
Mantua − Polymarket; a game Polymarket marks live shows its price and no
gap; a failed read is said in the bottom line. `mantua_polymarket_prices`
answers Polymarket-only questions with the sportsbook reference beside it
and crosses the untrusted-data boundary. A Polymarket price is a
comparison reference, never an executable Mantua price. (5) Marketplace
search results carry `payable`, sort payable first, and say when some or
all cannot be paid; the model calls only payable services and never
searches the marketplace for Polymarket. (6) The estimator, the forecast
ledger and real-trade execution do not change.

**Consequence.** Roadmap D-010 under Phase 11. Polymarket is the first
external price source in the slate; the column is labelled, the notes
explain it, and nothing about it is executable.

## D-148 — "Research further" is a workflow with free reads first and payable x402 sources second; Kalshi joins Polymarket behind one venue shape; the brief's snapshot takes its lines from the prediction markets (2026-11-08)

**Context.** After Task 111 a brief could still end on "Research further:
verify the quarterback and re-run" — a sentence with no step to take. The
owner: "Research further needs to be accessible … free or payable with
x402." The brief's snapshot also said "unavailable" for moneyline, spread
and total while Polymarket and Kalshi list all three for every NFL game at
no cost, and Kalshi was not read at all.

**Decision (owner, Task 112).** (1) Every brief carries a research plan:
one step per open question (quarterback, whether the market priced the
absences, line movement, team strength, head-to-head, missing standings
or injury data), each naming the free Mantua reads that answer it and the
x402 keyword for what free data cannot settle. (2) `mantua_research_further`
runs every free read in one call and lists payable services with price;
it never pays — the model offers the call and `call_paid_service` audits
it. A question is answered, partial (needs a paid source) or open (a read
failed); the dossier and the chips make each state visible. (3) Kalshi is
read free from its public trade API (winner, spread, total), matched by
abbreviation and Eastern date; Polymarket also yields its spread and total
nearest even money; both share one `VenueGame` shape, a one-minute cache,
same-team quotes and the in-play rule. (4) The slate tool takes
`includeKalshi`; `mantua_prediction_market_prices` replaces the
Polymarket-only tool; every agent and analyst analysis reads both venues
so the brief's snapshot fills moneyline, spread and total, named by venue
and never called a sportsbook line or an executable Mantua price. (5) The
estimator, the forecast ledger and real-trade execution do not change.

**Consequence.** Roadmap D-011 under Phase 11. "Research further" now has
a button and a result; the only remaining gap a reader can hit is a paid
source they decline, and the card says so.

## D-149 — Venue prices compare like with like (pregame with pregame, in play with in play, never across states); merge-when-green runs as a repository workflow on the `automerge` label (2026-11-08)

**Context.** Task 112 showed in-play Polymarket and Kalshi prices but
never compared them, reading spec §6.1 ("never compare pregame and
in-play as synchronized") as "never compare in play". The owner asked to
make them comparable. Separately, GitHub auto-merge and branch protection
are unavailable on this private repository's plan, so "merge when CI is
green" could not be delegated to GitHub.

**Decision (owner, Task 113).** (1) A venue price is compared only with a
counterpart in the same game state: pregame venue ↔ pregame book line and
pregame Mantua estimate; in-play venue ↔ Mantua's in-play estimate and the
other venue's in-play price. Across states the gap is null and the note
says "not synchronized". Kalshi carries no live flag: in play on Mantua's
feed means in play there. The slate's live list, the brief's snapshot
(`venueGaps`, `venueComparison`; `marketComparison` reads synchronized for
live vs live) and the prices card (`venueGapPoints`) carry the gaps.
(2) `.github/workflows/auto-merge.yml` squash-merges an open, non-draft,
same-repository PR labelled `automerge` once `typecheck + lint + test`,
`browser e2e (chromium)` and the mobile e2e check run have all succeeded
on its head commit, then dispatches CI, Browser E2E and
vercel-production-guard on main (a `GITHUB_TOKEN` merge triggers no push
workflows); an `AUTOMERGE_TOKEN` secret makes the merge a user action and
skips the dispatch. Delete-branch-on-merge is on. The standing "merge own
PRs once CI is green" approval is now carried out by labelling the PR.

**Consequence.** Roadmap D-012 under Phase 11. In-play games are no
longer a dead column on the slate; the first labelled PR after this one
lands tests the workflow end to end.

## D-150 — The agent paper trades unprompted only behind a double opt-in, only on Paper-trade briefs, one per game, inside the user's paper limits, with a thesis on every fill (2026-11-08)

**Context.** Task 109 shipped paper trading and left PT-010 open: the
agent trading paper on its own, so its judgement can be tracked without
anyone asking it. The owner asked for it.

**Decision (owner, Task 114).** (1) The loop acts only for a user who
switched on `paper.autoLoop` (default off) and already has an active
paper portfolio. (2) It acts only on matchups whose brief says Paper
trade — a material, explainable disagreement on complete data with
confidence above low — never on a bare gap, never on Research further or
Audit forecast. (3) One position per game; the stake is
`paper.autoLoopStakeUsd` capped by `maxStakePerTradeUsd`; the daily paper
budget, the master `enabled` switch and a per-run cap of five each refuse
with a reason. (4) Every fill records the brief's thesis and the agent's
probability for the paper side; every attempt writes an `agent_paper_trade`
audit row, success or refusal. (5) The tick runs hourly from Actions
behind the cron secret; analyses feed the forecast ledger as scans.
(6) Nothing touches USDC, the agent wallet or the real execution path;
unprompted paper sells are out of scope (positions settle on the final).

**Consequence.** Roadmap PT-010 closes; Phase 20 is complete. The paper
ledger now carries the agent's unprompted record beside the user's and
the agent's prompted paper trades, all labelled by actor.

## D-151 — The social agent is removed: no posting, no X account for the deployment, no social connection for a user (2026-11-13)

**Context.** D-107 made X the platform the agent posts to through one
deployment account, and the owner's 2026-10-21 change let a user connect
their own X account so the agent could post as them. Both shipped
(Task 070, migrations 0022, 0031, 0032).

**Decision (owner).** Remove the social agent and the ability to connect
the agent to a social account. Concretely: `lib/social` (templates, lint,
posting policy, the tick, card images, the X clients and OAuth), the
routes `/api/agent/social`, `/api/social/x/*` and `/api/cron/social-posts`,
the `mantua_post_to_x` tool and its prompt, the X env variables, the
`social-posts` Actions workflow, the client's social panel, and the
`@resvg/resvg-wasm` dependency with its bundled font. Migration 0038 drops
`social_posts` and `social_connections` (the sealed user tokens go with
the table) and the three posting columns of `agent_social_profiles`.

**What stays.** The reputation ledger and the public page at
`/agents/<handle>` (AE-005, AE-011 … AE-014, D-143): the profile row keeps
its handle, display name, bio and visibility, edited at
`PATCH /api/agent/profile`; the table keeps its original name so no data
moves. The support agent (AE-007 … AE-010) and its `support_tickets`
table are untouched. The footer's links to Mantua's own channels are
brand links, not the agent's, and stay. Historical `agent_post` activity
rows and `agent_social_post` audit rows remain readable under their
existing labels; nothing writes them.

**Consequence.** D-107 is superseded. The owner should revoke the X
developer app's credentials and delete the Vercel env values
(`X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET`,
`X_ACCOUNT_HANDLE`, `X_CLIENT_ID`, `X_CLIENT_SECRET`); the server no
longer reads them. Roadmap rows AE-001 … AE-004 and AE-006 are marked
removed.

## D-152 — Historical sportsbook odds come from The Odds API (US + `eu` regions); nflverse is the schedule spine; consensus is the median of proportional no-vig moneylines, defined only before kickoff (2026-11-15)

**Context.** The quant engine needs a market baseline: what the books
collectively believed about each NFL game, and when. Mantua had one
book's line from 2026-11-02 (`market_observations`, Task 081) and one
anonymous closing moneyline per game from nflverse. Neither gives
multi-book, timestamped history. The evaluation
(`docs/audits/2026-11-15-historical-odds-providers.md`) compared The Odds
API, SportsDataIO, OpticOdds and the free datasets.

**Decision (owner, 2026-11-15).** The Odds API is the provider: six
complete seasons of snapshots (every 10 min to September 2022, every
5 min since), eleven US books plus Pinnacle through the `eu` region
(option B), terms that permit indefinite storage and model training. The
`us_ex` region (Kalshi, Polymarket and other exchanges) is never
requested, consistent with D-139. nflverse's `games.csv` stays the
canonical schedule (season, week, home, away, kickoff, neutral site,
ESPN id, scores) and the closing-line cross-check.

**Definitions fixed here.** Implied probability from the raw American
price; no-vig by proportional normalisation (D-129) with `additive` as the
configurable alternative; consensus per game per snapshot = the median of
the books' no-vig home probabilities (mean and a Pinnacle-weighted mean
stored alongside), with the contributing books recorded. The opening line
is the earliest stored snapshot in which a book quotes the game; the
closing line is the last snapshot before the canonical kickoff. A snapshot
at or after kickoff is stored as in-play and never enters consensus.
Every value carries `as_of`; `get_consensus(game_id, as_of)` returns only
rows at or before `as_of` and before kickoff.

**Consequence.** Migration 0039 adds six tables (Task 001). The API key
is `ODDS_API_KEY`, environment only. The backfill is a one-off command
run by the owner on a paid plan; incremental ingestion is a command the
cron job calls. SportsDataIO remains the documented alternative behind the
same provider interface.

## D-153 — The market consensus is the forecasting benchmark: one forecaster interface, matched decision time, intersection of games, bootstrap interval before any verdict, declared out-of-sample split (2026-11-16)

**Context.** Task 001 gave Mantua a timestamped multi-book consensus and
`getConsensus(game_id, as_of)`. The quant engine's rule is that a model
earns weight only by beating the market out of sample, which needs one
harness every model is scored in, with rules that cannot be bent per run.

**Decision (owner brief 2026-11-16, Task 002).**

- **Interface.** `Forecaster.predict(gameId, asOf) → {pHomeWin, asOf,
source, metadata} | null`. The market consensus implements it
  (`closing`, `opening`, `offset(h)`), so do the current estimator and the
  Elo candidate as adapters; a new model is benchmarked by implementing it.
- **Comparison rules.** One decision time per game, kickoff − 1 h by
  default (D-128); every forecaster is asked as of that time; only the
  intersection of games both priced, with a binary outcome, is scored.
  A forecast stamped after the decision time aborts the run. The closing
  line is a separate, explicitly requested comparison. Ties are excluded
  and counted. Finals are "known" to a model 3.5 h after their kickoff.
- **Metrics.** Brier; log loss with clipping to [1e-6, 1 − 1e-6];
  accuracy as secondary; Brier skill score 1 − BS_model/BS_market and the
  log-loss difference; ten-bin reliability, expected calibration error,
  calibration slope and intercept by logistic regression on logit(p);
  sharpness as the forecast histogram.
- **Significance.** Per-game paired loss differences; seeded bootstrap
  (2,000 resamples, seed 20261116) percentile 95% interval; Diebold–Mariano
  at lag 0 (the paired t-test under independence) with a normal p-value.
  The verdict — beats / indistinguishable / worse than market — is read
  from the Brier interval alone; no verdict is printed without it.
- **Segments.** Market-favourite bands 50–60 / 60–70 / 70–80 / 80+,
  season stage, favourite side, season, and the top decile of
  disagreement with how it resolved; fewer than 30 games is flagged small.
- **Out of sample.** The caller declares train and test seasons; they must
  be disjoint; a training-season game is refused, never scored. The Elo
  adapter walks forward natively.
- **Record.** Every run writes `run.json` (run id from config, model
  versions and data version), `report.md` and the SVG charts under
  `docs/benchmarks/<runId>/`.

**Consequence.** The current estimator's weights were tuned on 2026 weeks
1–4 (Task 079); 2025 is held out for it. The Elo parameters were chosen in
Task 085 on 2026 data; its ratings chain through 2020–2024 and 2025 is the
test. Only 2025 carries consensus rows today, so the first report is one
season; the harness takes any seasons the feed holds.

## D-154 — The estimator's point-differential weight is on (200 bps per point, cap 1500) and the form gap is halved (1000): chosen walk-forward on 2020–2024, confirmed on held-out 2025 in the market benchmark; no post-hoc logit stretch (2026-11-16)

**Context.** Task 002's harness, once its adapter was corrected to
season-scoped facts, showed the estimator indistinguishable from the
market on 2025 (Brier 0.2223 vs 0.2116, Δ +0.0107 [−0.0025, 0.0267]) but
giving 80+ market favourites 0.68 where the market gave 0.85 and they won
92%; calibration slope 1.60. The point-differential term had weight 0
since Task 079.

**Decision (owner, Task 003).** `MARGIN_BPS_PER_POINT` 0 → 200,
`FORM_GAP_BPS` 2000 → 1000; cap unchanged at 1500. Chosen by the
walk-forward grid on every split with two or more training seasons and
better on every test season from 2022 to 2025; with the deployed
constants on held-out 2025 against the market: Brier 0.2191 (was 0.2223),
slope 1.09 (was 1.60), 80+ favourites given 0.77 (was 0.68), Δ +0.0075
[−0.0050, 0.0230], still indistinguishable from the market. A fitted
logit stretch (slope ≈ 1.25) was tested and rejected: its walk-forward
record is mixed and it adds nothing on top of the weights.

**Consequence.** `ESTIMATOR_WEIGHTS` changes, so `forecastModelVersion()`
changes and the ledger splits at the switch; the scorecard will show the
new version from its first forecast. The results-only replay, the Task
002 adapter and production share the constants. Commands:
`estimator:grid`, `estimator:calibration`, `benchmark:market` with
`models=legacy-tuned,legacy-calibrated`.

## D-155 — Favourite under-valuation: causes confirmed (over-shrinkage, flat link scale, point differential off), `v_fix_structural` is the candidate, post-hoc calibrators rejected, no candidate meets the promotion rule because of the 80+ band; the live D-154 weights await the owner's call (2026-11-16)

**Context.** The owner's brief for Task 003 asked for a baseline with
intervals, a verdict per candidate cause, versioned candidates, a
three-way split (train 2020–2022, calibration 2023–2024, test 2025),
Platt / beta / isotonic calibrators only if needed, and a promotion
recommendation rather than a deployment. D-154 had already deployed the
structural change the day before.

**Findings.** Baseline bias confirmed: slope 1.60 [1.12, 2.04]; 80+
favourites given 0.68 against 0.92 won. Causes: the 8-game record prior
and the 5000-bps record gap set the slope almost one-for-one (confirmed:
over-shrinkage and a flat link); the point-differential term existed with
weight 0 (confirmed: the strongest lever); home advantage moves nothing
on the slope (ruled out); Elo's fault is over-confidence (not v_current's);
training-data issues ruled out. `v_fix_structural` (200 bps/pt, cap 1500,
form 1000): slope 1.085 [0.77, 1.40], three of four bands clear, Brier
0.2191 vs 0.2223 (Δ −0.0032 [−0.0100, 0.0025]), underdog edges 134 → 87.
Calibrators fitted on 2023–2024 learn the wrong direction (the structural
model was over-confident in 2023) and are rejected. Every candidate fails
the 80+ band (model −0.154 [−0.238, −0.055] vs actual; the market itself
is −0.067 there on 37 games).

**Decision.** `v_fix_structural` is the candidate under observation; no
calibrator; the 80+ band is re-tested when a second consensus season is
ingested. **Owner, 2026-11-16: the live D-154 weights stay.** Production
keeps `v_fix_structural` as the observed candidate — not worse than
`v_current` by any interval, better calibrated by every measure but the
37-game 80+ band — and its production forecasts are the shadow record
the promotion rule is re-run against. Nothing blends toward the market.

## D-156 — Core adjustments: Elo team strength and the QB adjustment earn their place; rest, travel, non-QB injuries and team-specific home field do not; `v_adjustments` (Elo + home + QB) is recommended as the shadow candidate in place of `v_fix`; the bootstrap generator is corrected (2026-11-17)

**Context.** The owner's Task 004 brief: improve team strength, home field
and rest, QB availability and other injuries, in that order, each scored
out of sample against the previous version and the market at two decision
times, and keep only what earns its place.

**Findings** (walk-forward 2021–2025, 1,420 games; 2025 vs the market).
Elo strength (K 20, home 30, carry 0.5, margin multiplier on) beats v_fix
by −0.0054 [−0.0096, −0.0014], almost all of it in weeks 1–6 where v_fix
is over-confident. The QB adjustment (expected starter minus the starters
behind the rating, EPA per dropback × 35) helps at both times, most at
kickoff − 1 h (+0.0026 [0.0010, 0.0042] when removed; −0.0078 in QB-change
games). Rest, travel, non-QB injuries and team-specific home field show
no out-of-sample value and are removed; the home-field era and neutral-
site refinements do not help either (a single constant would do slightly
better) but home field stays under the declared structural rule. v_fix's
strength column adds nothing once Elo is in. `v_adjustments` beats v_fix by
−0.0045 [−0.0088, −0.0004] (report time) and −0.0064 [−0.0108, −0.0021]
(inactives), slope intervals include 1, and the 80+ favourite gap narrows
from −0.154 to −0.109 but its interval still excludes 0. Neither beats
the market on 2025.

**Decision (recommendation, for the owner).** `v_adjustments`, scored at
kickoff − 1 h, replaces `v_fix` as the shadow-mode candidate once
production can compute it (live Elo with these parameters; live QB values
from ESPN injuries and stats) — a separate task. No paid injury source.
No production change in this task.

**Correction.** `seededRandom` in `lib/benchmark/significance.ts` was a
floating-point LCG that overflowed 2^53 and cycled; every bootstrap
interval in Tasks 002–003 used it. Replaced with Mulberry32; Tasks 002 and
003 re-run; no verdict changed. The same generator remains in
`lib/forecast/confidence.ts`, `confidence-fit.ts`,
`team-strength/shadow-report.ts` and `team-strength/replay-lib.ts`.

## D-157 — Three independent models and five specialists are built and registered; none adds measurable information beyond the closing line; the synthesis task starts from the market (2026-11-17)

**Context.** Task 005 (owner brief 2026-11-17; models approved the same
day): models methodologically different from the main one, plus each Task
004 adjustment as a standalone specialist, each scored for accuracy and
for information beyond the market, without combining anything.

**What was built.** Margin rating (ridge on final margins), efficiency
(opponent-adjusted EPA, Task 085's adjustment reused), team-stats logistic
(box-score rates); specialists Elo (baseline), QB, injury, rest, home, as
log-odds adjustments on the Elo baseline with explicit silence. All
walk-forward from 2016, configurations chosen on training seasons; no
market input (registry test). Market proxy for the information test: the
nflverse closing line (owner-approved); confirmation against the 2025
consensus.

**Findings.** Every model is worse than the closing line by 0.009–0.018
Brier and adds no measurable information when combined with it (every
log-loss interval includes 0). Models are calibrated (pooled slope
intervals include 1) and diverse (disagreement correlations 0.50–0.79;
only Elo ~ v_adjustments at report time reaches 0.94). Leads only:
efficiency improves log loss against the 2025 T − 1 h consensus by 0.0027
[0.0006, 0.0047]; the report-time QB adjustment has a negative coefficient
against the close (−1.16 [−2.20, −0.11]), i.e. the closing line already
prices QB news.

**Decision.** All eight models stay in the registry as candidates; the
synthesis task weights from the market and must find value out of sample
before any model gets weight. More consensus seasons (the monthly Odds
API backfill) are the precondition for testing at the decision time
instead of the close.

## D-158 — One calibration module scores every probability; scorecards for the market and every registered model; live forecasts recorded immutably before kickoff (2026-11-17)

**Context.** Task 006 (owner brief 2026-11-17). Before it, Brier and log
loss were computed separately in about twenty files, ECE in three, the
calibration slope in two (each with its own Newton solver, plus a third
solver for the beta calibrator), and the bootstrap in six.

**What was built.** `server/src/lib/calibration/` is the only
implementation of every scoring and calibration metric:

- scores, the Murphy decomposition, fixed and equal-count reliability
  with Wilson intervals, ECE and MCE;
- slope and intercept with Fisher and bootstrap intervals, and
  Spiegelhalter's test;
- the seeded bootstrap, segments, rolling windows, the drift rule and
  verdicts.

Every former duplicate imports it. The Task 002 reruns match to
2.2 × 10⁻¹⁶, and the production scoring code is unchanged to 10⁻¹⁶.
There are 26 backtest scorecards: the closing line, the 2025 consensus,
the five Task 003 versions, and the nine Task 004–005 forecasters at both
decision times. Live forecasts go to `live_model_forecasts` (migration
0040). The database stamps the time, refuses rows at or after kickoff,
and refuses UPDATE, DELETE and TRUNCATE.

**Rules fixed here.**

- Minimum games: 10 per bin, 30 per segment and for Spiegelhalter, 200
  for a verdict.
- Verdicts come from the bootstrap slope interval only (below 1:
  overconfident; above 1: underconfident; else well calibrated). The
  intercept is a separate flag.
- Drift: a 100-game window breaches when its slope leaves the backtest
  slope ± 0.5, or its ECE exceeds the mean backtest window ECE + 0.05;
  three in a row raise the alert. The ECE baseline must come from
  same-size windows. The pooled ECE made every window breach, the
  closing line's included. Simulated false alarms are about 2% per five
  seasons.
- Live scoring excludes and counts pending games, ties, games whose
  kickoff moved by more than 15 minutes, and rows after kickoff.

**Findings.**

- Every forecaster is well calibrated except `v_current` (the pre-D-154
  estimator): underconfident, slope 1.60 [1.09, 2.20], Spiegelhalter
  p = 0.04. This independently confirms D-154/D-155.
- The closing line is best calibrated: ECE 0.017, slope 1.06 [0.91,
  1.22].
- The models trail it by 0.009–0.018 Brier with slopes 0.86–0.99. All
  intervals include 1.
- The 2025 consensus at decision time is indistinguishable from the
  close.
- No drift alert fired.

**Decision.** All scoring goes through the module. Live recording starts
when three things happen: the owner sets the repo secret `DATABASE_URL`,
migration 0040 is applied in production, and Actions minutes are
available.

## D-159 — On 890 unseen games, no Mantua forecaster adds information beyond the closing line; the market is more reliable for all 14; prospective test built, interim until powered (2026-11-19)

**Context.** Task 007 (owner brief 2026-11-18). Every season from 2010 to
2026 had already been used. The owner approved 2006–2009, never loaded
before, as a historical vault.

**What was done.**

- **Guard.** A vault guard on every data reader and every fitting
  function.
- **Pre-registration.** A plan committed before the vault was opened
  (`6932af7`), with the 14 candidates frozen by code hash.
- **One evaluation.** The vault was evaluated once, with each model
  fitted only on 2001–2005.
- **Prospective test.** Forecasts recorded under frozen versions, with
  hourly market capture and a weekly interim report.

**Findings.**

- **Every candidate, at both decision times, is "market is more
  reliable".**
  - The Task 004–005 models' log loss runs 0.015–0.023 per game above the
    close, with adjusted p 0.035–0.050. Six of those lines sit at the
    0.05 threshold.
  - The Task 003 versions run 0.027–0.070 above the close, with adjusted
    p 0.004–0.012.
- **No model coefficient beyond the market is significant,** and no
  out-of-sample combination gain is below zero.
- **The vault rules out gains of 0.006 log loss or more,** but not the
  0.002–0.003 seen in development.
- **Calibration.** `v_current` is underconfident (slope 1.27
  [1.01, 1.58]). The isotonic calibrator is overconfident (0.49
  [0.25, 0.74]). The production estimator is calibrated (0.84
  [0.67, 1.04]).

**Decision.**

- **Stage 1 answer.** Mantua's forecasts do not add detectable
  information beyond market prices, and the market is the more reliable
  estimate.
- **Models don't override the market.** They should anchor on it.
- **The isotonic calibrator is retired from consideration.**
- **The prospective record is the only route to a different answer.**
  Its targets are 1,385, 849 and 300 games per decision time. It starts
  when the owner sets `DATABASE_URL` and `ODDS_API_KEY`, applies
  migration 0040, and Actions minutes are available.

## D-160 — The synthesis engine weights only models that pass the Task 007 gate; none does, so Mantua's consolidated probability is the market consensus; the engine runs in shadow (2026-11-20)

**Context.** Task 008 (owner brief 2026-11-19). Combine the market with
model signals, using weights learned only from out-of-sample forecasts,
with the Task 007 verdicts as the gate.

**What was done.**

- **Pre-registration.** The combination form, the methods, the λ grid,
  the method-choice rule, the evidence flag and the shadow-mode rule were
  committed before any result (`ef1caff`), with failing tests next
  (`314b8bc`).
- **The engine.** `lib/synthesis/`: the gate, a market-anchored shrunk
  stacking, the out-of-sample, vault and evaluation-window guard, the
  bootstrap interval, the evidence flag, the registry, the refit schedule
  and the Task 002 forecaster adapter.
- **The evaluation.** Nested walk-forward folds 2023–2025 on Task 007's
  development forecasts. The 2025 fold was never used for any choice.
  2025 was also checked against the decision-time Odds API consensus.
  Report: `docs/benchmarks/synthesis-008-2026-11-20/`.

**Findings.**

- **Gate.** All 14 candidates are "market is more reliable" at both
  decision times. Nothing is eligible.
- **Method choice** (nine walk-forward candidates admitted, gate off,
  2023–2024 folds): the market alone has the lowest log loss at both
  decision times, so the rule chooses "market only".
  - Equal weights is worse beyond the interval: +0.0085 at kickoff −
    24 h, +0.0072 at − 1 h.
  - Unregularized stacking is worse by +0.006 to +0.010, and its weights
    swing and flip sign from fold to fold.
  - Shrunk stacking is within the interval of the market:
    +0.0003 [−0.0043, 0.0048] and +0.0007 [−0.0038, 0.0052].
- **Held out (2025).** Gate-off shrunk stacking is −0.0022 to −0.0024
  log loss against the close (intervals include 0). Its weights are
  small (|w| ≤ 0.07 at λ 30). The team-strength models get small
  negative weights, so it leans away from them. The home, rest and
  injury specialists get small positive ones.
  - Its evidence flag fired on 22–43 games. At kickoff − 1 h the flagged
    games' log loss was −0.019 [−0.034, −0.001] against the close.
  - That is one diagnostic among many unadjusted comparisons, on a method
    the pre-registered rule did not choose, for models the vault found
    uninformative. It is not evidence.
- **Production.** The synthesis equals the market:
  - slope 1.01 [0.74, 1.36] on 2025 against the close;
  - slope 1.01–1.02 against the decision-time consensus.
  - The shadow-mode rule is met only for that reason.

**Decision.**

- **Production synthesis versions are "market only":**
  `syn-d7f22b1bb39d` (kickoff − 24 h) and `syn-d59e79ed6c19` (− 1 h).
  They serve 2026, and the evidence flag is never true.
- **Shadow mode: yes, as a recording.** The hourly recorder writes model
  `synthesis` under these versions, so the engine's live record starts
  now. It adds no information beyond the market until a model passes the
  gate.
- **Refit once a year from August 1,** with the gate re-read. A model
  enters only through a new Task 007-style verdict, never through the
  gate-off diagnostics above.

## D-161 — The explanation layer splits every model's gap to the market exactly by factor, labels each material gap with an out-of-sample track record, and says only what the data supports; every category's record favours the market (2026-11-20)

**Context.** Task 009 (owner brief 2026-11-20). Show what the market
believes, what each model predicts, why they differ, and whether a
difference has historically meant anything.

**What was done.**

- **Rules first.** The rules were pre-registered (`docs/tasks/009`),
  with tests written before the code.
- **Attribution.** Every model's log-odds is rebuilt exactly from its
  fitted run, without changing model code. The market's price is split
  by a market-implied factor model.
- **Classification and track record.** Each material gap is classified,
  with a track record on Task 007's walk-forward forecasts against:
  - the closing line, 2021–2024;
  - the decision-time consensus, 2025;
  - the consensus one hour before kickoff, for −24 h forecasts in 2025
    (timing).
- **Summaries** come from templates and are checked for faithfulness.
- **A weekly slate** covers the current week.

**Findings.**

- **Attribution is exact:** 8.9e−16 worst error over 43,862 gaps.
- **Classifier accuracy, hand-checked.**
  - The pre-registered rules got 60%.
  - Revised twice, as the brief allows, they get 90% (18 of 20, Wilson
    70–97%) on a fresh sample.
  - The remaining misses are QB news the inputs did not carry.
- **The market wins in every category.** In every category with enough
  games the model lost to the market:
  - input difference: +0.079 to +0.088 log loss;
  - structural: +0.043 to +0.053;
  - valuation: +0.028 to +0.036;
  - information timing: +0.050.
  - The two exceptions are cells with no clear difference. No category
    beat the market.
- **Summaries are faithful:** 855 of 855 trace to their data.

**Decision.**

- **Advice.** "Defer to the market" is the default advice, and with no
  model past the 008 gate it is the advice on every 2025 case but one.
  "Investigate further" needs the evidence flag, which no model can set
  today.
- **The classifier is informative, not proof.** The owner reviewed
  round 3's two misses on 2026-11-20 and agreed both are misses. The two −24 h misses show its limit: news
  the model's inputs lack shows only as the market's unexplained price.
- **Outside the task.** Three frozen-model behaviours are recorded in the
  task doc, not changed:
  - the −1 h injury proxy looks past kickoff;
  - the estimator gives a home bonus at neutral sites;
  - no injury-report staleness marker exists.
    Fixing any of them is a new model version and restarts its prospective
    record.

## D-162 — Models reach production only through the lifecycle: shadow on the same inputs, pre-registered criteria, the owner's typed approval; the deployed estimator is production, three candidates are in shadow (2026-11-20)

**Context.** Task 010 (owner brief 2026-11-20). Tasks 003, 004, 008 and
087 ended with a shadow-mode recommendation, but there was no lifecycle,
no isolation proof and no way to promote, roll back or fall back.

**Owner decisions (2026-11-20).**

- **Decision times.** Shadow uses kickoff − 24 h and − 1 h. The brief's
  Friday and −90 min would need new feature code, so new versions, and
  would restart every prospective record. That stays a separate decision.
- **Production.** The deployed estimator (`v_fix_structural`, the D-154
  weights) is registered as the production model, grandfathered.
- **Shadow Elo** (D-134) joins the lifecycle as a candidate.

**What was built.**

- **An append-only lifecycle log** (migration 0041). State is replayed
  from it, with transitions validated.
- **A CLI** for register, shadow, promote, rollback, kill, restore and
  retire. Promote and restore need the owner typing the exact statement
  at a terminal.
- **Serving reads the slot.** It serves market consensus, stated, on the
  kill switch, a demotion, or a model it cannot run.
- **Default-deny isolation,** with static and functional tests.
- **Per-model failure isolation** in the recorder and the live tick, a
  snapshot id on every forecast, and a run log.
- **A weekly shadow report** with alerts and automatic demotion.
- **Pre-registered promotion criteria**
  (`docs/shadow-promotion-criteria.md`, committed `e1af1d4` before any
  result).

**Registry today.**

- **Production:** `v_fix_structural@task-003+82bd451eb7f9`.
- **Shadow:**
  - `v_adjustments@task-004+0f45c5191a20`;
  - `synthesis@syn-d7f22b1bb39d` (−24 h) and `synthesis@syn-d59e79ed6c19`
    (−1 h);
  - `shadow-elo@elo-shadow-k28-h35-c0.5-elo-seed-2026.1`.
- **Development:** the other 12 recorded models.
- **No recommendation is possible yet.** The shadow records started on
  2026-11-20 (shadow Elo on 2026-11-03), and the minimum is 849 games per
  decision time and a full season. The earliest is after the 2027
  season's Super Bowl, and 849 games likely takes until about 2029.
- **Promoting `v_adjustments`** would also need a serving implementation
  (live Elo and QB values in the app). Promotion refuses it until one
  exists.

**Decision.**

- **The only route to production.** No model reaches production except
  through a lifecycle promotion with the owner's recorded approval. The
  agent prepares evidence and stops.
- **No early promotion.** Interim numbers are never acted on.
- **Restoring after the kill switch or a demotion is the owner's** (a
  typed approval).

## D-163 — Stage 1 gate: no model signal beats the market; conditional pass, with two waivers (signed off by the owner 2026-11-21)

**Status: signed off.** The agent prepared this under Task 011 and
stopped. On 2026-11-21 the owner chose "Conditional pass", accepting
waivers W-1 and W-2.

**Context.** Task 011 audited Tasks 001–010 under a method pre-registered
in `docs/tasks/011-stage-1-gate.md` (committed before any audit result).

- **Report.** `docs/stage-1-gate-report.md`, generated from committed runs.
  Every number links to its run file.
- **Audits.** Completion: `docs/benchmarks/gate-011-2026-11-21/completion-audit.md`.
  Integrity: `static-audit.json`, `lookahead.json`,
  `lookahead-extended.json`, `prod/prod-audit.json`,
  `reproduction-diffs.json` in the same folder.
- **Independent review.** `docs/benchmarks/gate-011-2026-11-21/review.md`.
  A separate agent on a different Claude model (Sonnet), told to break the
  conclusions. Its findings and their resolutions are recorded there.

**What the evidence shows.**

- **On unseen games (the 2006–2009 vault), the market is more reliable**
  for all 28 model × decision-time lines, and no line or segment cell shows
  a model adding information. The 28 lines are 17 distinct results: the
  vault has no injury, snap-count or report-time QB data, so it says little
  about those signals.
- **Leads, not findings.** Efficiency against the 2025 decision-time
  consensus (2 of 36 uncorrected Task 005 tests) and one of 58 uncorrected
  Task 009 cells. Neither is used for any claim.
- **Prospective record.** Running since 2026-11-20, every line interim
  (1 game scored).

**Integrity findings needing a waiver.** The pre-registered rules give a
**Fail** for an integrity failure in a result the conclusions rely on. The
recommendation below holds only if the owner accepts that the conclusions
do not rely on these two findings.

- **W-1, look-ahead.** The kickoff − 1 h results of injury (the game's own
  snap counts) and of qb and v_adjustments (recorded starters, a proxy for
  the announced starter). All three are excluded and shown as direction
  only. Each is a "market is more reliable" verdict that leakage could only
  have flattered. The frozen models are not changed: changing them restarts
  the prospective record.
- **W-2, the vault reproduction** missed the 1e−12 rule for efficiency's
  combination gain (311 differing fields; none of them a verdict or a
  segment reading). The probable cause is nflverse's 2026-11-17
  play-by-play re-release, but it is not proven, because the vault's input
  files were not kept. Efficiency's verdict rests on the paired test, which
  reproduced exactly.

**Recommended: Conditional pass.** The alternatives are **Pass**, which
the reviewer and the agent both consider wrong while results are interim,
and **Fail**, which is what the rules give if either waiver is refused.

**Conditions, with dates.**

| #   | Condition                                                                                                                                                                                                                                        | By                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| C-1 | The live recorder runs inside every kickoff − 1 h window. On its first scheduled day GitHub ran it three times, and the −1 h window is one hour wide (`live-cadence.json`). Proposed as its own task; any external-trigger setup is the owner's. | before 2026-11-22 17:00Z, the first Sunday −1 h window |
| C-2 | The first Task 010 run-log rows and input snapshot ids in production, confirmed by a read-only gate audit (`gate-audit.yml`).                                                                                                                    | 2026-11-24, after the week's Monday game               |
| C-3 | A decision-time market recorded for scored games (`withDecisionMarket` above zero in the prospective report).                                                                                                                                    | 2026-11-24                                             |
| C-4 | The prospective targets: closing line value 300 games (about the rest of 2026 plus 2027), market-more-reliable 849 per decision time (about 3 seasons), outcome tests 1,385 (about 5 seasons). Interim until reached; no verdict before.         | read at each weekly report                             |

- **Lapse.** If C-1 to C-3 are not met by 2026-12-01, the conditional pass
  lapses and the gate is reviewed again.
- **Scheduled re-review** after the 2026 regular season, with the first
  full season's prospective record.

**Stage 2 signal eligibility** (`docs/benchmarks/gate-011-2026-11-21/eligibility.json`,
schema `stage2-signal-eligibility/1`):

- **No model signal is approved.** Stage 2 (EV, trade quality, position
  sizing) uses the market consensus as its probability; models appear only
  as research context.
- **The synthesis versions** are listed as what they are: the market
  consensus, since no model passed the Task 008 gate.
- **Shadow Elo** has no vault verdict. The pre-registered table has no row
  for that case, so it is listed as not approved for the owner to decide.

**Owner sign-off (2026-11-21).** Conditional pass, accepting W-1 and
W-2. The conditions C-1 to C-4 and the lapse on 2026-12-01 apply as written.

**Conditions accepted (owner, 2026-11-24).** The owner accepted C-1, C-2
and C-3 as met, on the read-only audit of 2026-11-24 (gate-audit run
45305484580; `docs/benchmarks/gate-011-2026-11-21/prod/conditions-2026-11-24/conditions.json`).
For C-1 the owner accepted the hourly cron-job.org dispatch (from
2026-11-24) as meeting it, with the two week-12 kickoff − 1 h windows
missed before it on record. The lapse on 2026-12-01 no longer applies.
C-4 stays open and is read at each weekly report; the re-review after the
2026 regular season is unchanged.

**C-4 amended (owner, 2026-12-16, D-184):** the outcome-test target is
1,470 games per decision time, not 1,385. The other targets are unchanged.

## D-164 — Task 012 venues: Polymarket (international) first and alone, under an extended D-139; Kalshi not until written authorization; Polymarket US not until its Market Data Agreement is accepted; Mantua's own markets when they open (draft 2026-11-21, amended the same day after the Polymarket US terms reading; signed off by the owner 2026-11-21)

**Context.** Task 012 (Stage 2) reads live prices, book depth, liquidity
and volume for NFL game contracts across prediction-market venues,
read-only, and stores book snapshots and every top-of-book change for
`as_of` queries. The brief makes the venue list a gate: no integration
code before the owner approves it. The research, read 2026-11-21 from
official sources, is in `docs/venues/` (comparison in
`docs/venues/README.md`).

**Findings.**

- **Polymarket (international).**
  - Public REST and a public websocket, apparently full books, generous
    limits.
  - Terms of Use still effective 2026-08-11, so D-139's reading stands.
  - No sequence numbers: gaps are inferred from hashes and timestamps and
    resolved by a REST snapshot.
  - Historical books do not exist, so `as_of` depth comes only from what
    Mantua stores.
- **Kalshi.**
  - Technically the best feed.
  - Developer Agreement v1.1 (unchanged) limits API use to a member's own
    trading and bars storing, caching and benchmarking. The Data Terms
    bar public display and ML without written authorization.
  - The websocket needs a member key even for public channels.
- **Polymarket US.**
  - App Terms (effective 2026-10-23, read in full in
    `docs/audits/2026-11-21-polymarket-us-terms-reading.md`) cover its
    APIs. They limit data to one's own trading on the DCM and bar bulk
    downloads, derived commercial works, display and AI/ML use without an
    express licence.
  - Its Data Guide offers that licence for read-only consumers: a Market
    Data Agreement from `data@polymarket.us`, read-only scopes, L2 depth
    and a gRPC stream. The agreement's text is not public.
- **Mantua on Arc.** Markets are held closed (G-017 / G-018), so there is
  nothing to read yet.

**Proposed decision.**

1. **Polymarket (international) is the only venue in Task 012's first
   build.** It is read-only, from documented public endpoints, with
   `MANTUA_USER_AGENT`, behind its own flag, off by default.
2. **D-139 is extended** from `t24` / `t1` quotes to continuous storage of
   book snapshots and top-of-book changes. The scope is the moneyline,
   spread and total markets Task 012 maps for NFL games. D-139's six
   conditions apply in full:
   - every stored row carries the Terms' effective date;
   - stored rows are quarantined, never deleted, on a clean stop;
   - nothing is redistributed.
3. **Operator-only.** The cross-venue view and every venue price, depth
   and executable-price output are operator-only (`MANTUA_OPS_KEY`) under
   condition 2. A public surface needs the owner to widen condition 2
   first.
4. **Kalshi is excluded** until Kalshi grants written authorization for
   storage, internal benchmarking and, if wanted, display. The adapter
   interface admits it later without change.
5. **Polymarket US is excluded** until the owner obtains its Market Data
   Agreement and the agent's reading of it shows internal storage and
   benchmarking are permitted. The public gateway is not used: its Terms
   bar this use. If the agreement is accepted, Polymarket US is added as
   the second venue on its read-only scopes, with keys from env vars and a
   pinned, health-checked gRPC client.
6. **Mantua's own Arc markets get an adapter when the first market
   opens.** The interface allows a derived (quoter) book and blocks in
   place of sequence numbers.

**Recommended alongside (owner's actions; the agent sends nothing).**

- The note to `hello@polymarket.com` that the 2026-11-05 reading proposed,
  now covering continuous storage.
- A request to `data@polymarket.us` for the Market Data Agreement.
- A request to Kalshi for written authorization.
- A re-read of the existing D-148 display of Kalshi and Polymarket prices
  in agent briefs against Kalshi's display and caching clauses and D-139
  condition 2. Task 012 changes neither.

**Owner sign-off (2026-11-21).** Approved as amended: items 1–6 apply as
written, including the extension of D-139 in item 2 and the operator-only
rule in item 3. Task 012's integration work (Phases B–D) may start, on
Polymarket (international) only. The three requests listed above stay the
owner's to send; none is a precondition for the build.

**Display and caching re-read (owner, 2026-12-07).** The re-read above
also covers the comparison page (beta iteration 1), which shows Kalshi
prices and caches them for 60 seconds. The owner reported it done: "D-164

- the check is done". Its finding is not written here; the owner did not
  state it. Items 1–6 are unchanged: Kalshi data is still not stored or
  benchmarked without written authorization.

## D-165 — The four Polymarket NFL wording templates in the first review queue are approved for automatic mapping (owner, 2026-11-21)

**Context.** Task 012 maps a venue contract automatically only when its
wording is plain or matches an owner-approved template
(`server/src/lib/venue-data/templates.ts`). Every Polymarket game contract
carries overtime, tie and no-result clauses, so the first live discovery
(2026-11-21, 230 contracts over 23 games) queued all of them, under four
templates:

| Template           | Kind      | Wording                                                                                   |
| ------------------ | --------- | ----------------------------------------------------------------------------------------- |
| `ad30f07a78d1a64b` | moneyline | Team X wins; overtime included; a tie resolves 50-50; no result by the deadline: 50-50    |
| `807c2add68d20a8c` | total     | Over N or more combined points, else Under; silent on overtime; no result: 50-50          |
| `71aa8bd02f3221bf` | spread    | The home team wins by N or more, else the other side; overtime included; no result: 50-50 |
| `315f89201e9dd404` | spread    | The same, with the away team to cover                                                     |

**Decision (owner: "All four").** All four are approved. A contract whose
wording matches one of them maps automatically, keeping its flags:

- `tie_resolves_half` and `no_result_resolves_half`: the venue price is not
  exactly P(team wins);
- `overtime_unstated` on totals.

**Limits.**

- An approval covers only these exact templates. Any reworded sentence
  makes a new template id, which goes back to review.
- An approval never overrides a game problem: an unmatched game, a
  home/away swap or a kickoff moved by more than an hour stays in review.

**Consequence.** The cross-venue view computes a gap to the consensus for
mapped, fresh, pregame venue prices. Production still runs no feed until
the owner sets `VENUE_DATA_ENABLED=1`.

## D-166 — Polymarket NFL rules that neither the API nor the rules text states are confirmed by the owner (2026-11-21)

**Context.** Task 013 makes a contract spec complete only when every
payout-affecting rule is known from the venue API, the rules text or the
owner's confirmation. Polymarket's NFL rules text and Gamma fields are
silent on five payout rules. Its documentation, but not its API, states
the payout. The first live sync (260 contracts) left every contract
incomplete.

**Decision (owner: "Confirm all six as written").** Recorded in
`server/src/lib/contract-spec/confirmations.ts`, each field marked
`owner_confirmed` with this decision id:

1. **Pays per contract:** $1 per winning share (Polymarket documentation).
2. **Game moved to another venue:** the market settles on the game as
   played. A move alone changes nothing; only the start deadline applies.
3. **Forfeit:** settles on the winner the official result source records.
4. **Score correction:** a resolved settlement stands; later corrections do
   not change it.
5. **Totals:** overtime counts. The official combined score includes
   overtime.
6. **Late settlement:** later than 24 hours after kickoff. This drives the
   `late` flag and does not affect payout.

**Limits.** A confirmation fills only a field the venue leaves unknown. It
never overrides what the venue's API or rules text states. A new rules
text or clarification is a new spec version, flagged for review whatever
these confirmations say.

**Consequence.** Polymarket moneyline, spread and total contracts become
spec complete, so the cross-venue view computes the gap between a venue
price and the consensus's payout probability under the contract's rules.
Settlements are judged on time against 24 hours.

## D-167 — Task 022: the Polymarket (international) live-account integration is held; the ledger runs on paper accounts (owner, 2026-11-22)

**Context.** Task 022 builds the portfolio ledger and requires the
owner's approval of each venue's account API before any integration.
`docs/venues/polymarket-account-api.md` documents Polymarket's account
data access and recommends holding: the Terms do not permit trading from
the United States, D-139 condition 4 is "no wallet, no orders", a
standard API key can trade and carries no checkable scope, and no record
gives the fee charged on a fill.

**Decision (owner: "Yes, hold").** No live account reader is built for
Polymarket (international). `readerFor` in
`server/src/lib/ledger/venue-report.ts` returns none, and a test fails if
the ledger module contacts a venue.

**Consequence.** The ledger, balances, positions, marks, reconciliation
and `PortfolioState` run on paper accounts and recorded fixtures. Live
reconciliation compares nothing until a reader is approved. The
address-only design in the venue document (public Data API and the
on-chain collateral balance, no API key) is the starting point if the
owner reopens this, and would need its own approval. Kalshi and
Polymarket US stay closed under D-164.

## D-168 — Task 030: the research agents' approved sources; ESPN's site API approved for production use (owner, 2026-11-23)

**Context.** Task 030 requires owner approval of every source the
research agents read. `docs/sources/research-sources.md` compared nine
candidates and proposed Sportradar NFL, nflverse injury reports and the X
API (allowlisted accounts), and left out the ESPN site API because it has
no contract (D-102 keeps it as a prototyping-only fallback).

**Decision (owner: "Approve 1–2 only", then "ESPN's site API, dont limit
to prototyping").** The approved list, version 1, is Sportradar NFL
(official tier), nflverse injury reports and weekly rosters (official),
and the ESPN site API (established outlet), for production use. The X
API is not approved.

**Consequence.** `server/src/lib/research/approved.ts` lists exactly
these three and refuses any other host. Because ESPN has no contract,
Mantua stores and shows only headlines, excerpts of at most 20 words and
links. D-102's provider selection for game data (Sportradar primary when
configured) is unchanged by this decision.

## Stage 3 — decisions needed before any task starts (drafted 2026-11-23, signed off 2026-11-24)

The Stage 3 plan (`docs/tasks/stage-3-plan.md`) needed eight owner
decisions before any of its tasks (115–126) starts. The agent drafted
them on 2026-11-23 and stopped. **The owner signed off all eight on
2026-11-24**, accepting every recommendation. No Stage 3 task starts
until the Stage 2 gate (Task 029) is signed off and
`docs/stage-3-readiness.md` is merged into the plan (D-176).

## D-169 — Stage 3 venue: where live orders could go (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** Stage 3 places live orders. Every external venue Mantua
reads is closed to orders:

- **Polymarket (international):** its Terms do not permit trading from
  the United States; D-139 condition 4 is "no wallet, no orders"; the
  live-account integration is held (D-167).
- **Kalshi:** closed until written authorization (D-164).
- **Polymarket US:** closed until its Market Data Agreement is accepted
  (D-164). Trading is a further step: a regulated exchange, with its own
  account, onboarding and trading terms, none read yet.
- **Mantua's own markets on Arc:** the Dynamic Market stack is deployed
  (chain 5042), users hold their own Privy wallets and agents hold Circle
  developer-controlled wallets. Markets are **held closed** until G-017
  (staging kill-switch drill, two weeks of dogfood, 10+ funded
  transactions); `factory.marketCount()` was 0 on 2026-11-06. The audit
  gate was signed off without an external audit (G-018). The consumer
  trade path (S-1 in the plan's inventory) already builds live swaps for
  the user's wallet, outside every Stage 2 control.

**Options.**

| Option | Live orders go to                                                                             | What it needs first                                                                                                   | Consequences                                                                                                                                                                                                                                                            |
| ------ | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | Mantua's own markets on Arc only                                                              | G-017 closed and markets opened (owner); the Task 076 hook sign-off; Task 115's adapter                               | Mantua's own data, no third-party terms. Mantua is both the market operator and, through the agent, a participant: the plan must disclose this and keep operator data (keeper, resolver, seeding) out of the agent's inputs. AMM only: no resting orders, no order book |
| B      | Polymarket (international)                                                                    | Reversing D-139 condition 4 and D-167, and a jurisdiction Polymarket's Terms permit                                   | Not available to a US-based operator or US users on the Terms as read. Listed for completeness                                                                                                                                                                          |
| C      | Polymarket US                                                                                 | The Market Data Agreement (D-164), the trading terms read in full, an account, and counsel on Mantua acting for users | A regulated route; Mantua placing orders for users is likely an intermediary role needing its own analysis. Months, not weeks                                                                                                                                           |
| D      | Kalshi                                                                                        | Written authorization (D-164), the member agreement read, counsel as for C                                            | As for C                                                                                                                                                                                                                                                                |
| E      | None in Stage 3: build every control, prove it on a fork and Arc Testnet, place no live order | Nothing external                                                                                                      | No real money at risk; the gate can at best be a conditional pass on rehearsal evidence, with the live pilot as its condition                                                                                                                                           |

**Recommendation: A, reached through E.** Build and rehearse every
control on a fork and Arc Testnet first (Task 125). Place live orders
on Mantua's own Arc markets only after G-017 is closed by the owner and
the rehearsal passes. B is excluded on the Terms. C and D stay open as
later, separate decisions, each needing the reads and counsel listed.

**Consequences if accepted.** Tasks 115, 119 and 121 target Arc. No
code path to any external venue's order, cancel or transfer endpoint is
built, and the gate checks this (its check 8). Stage 3's live pilot
cannot start while markets are closed.

**Owner sign-off (2026-11-24).** Option A, reached through E, as
recommended (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)"). The prerequisites stay owner actions and remain open:
G-017 closed and markets opened, and the Task 076 security sign-off for
the current hook address (P0 audit P0.1-5). No live order goes to Arc
Mainnet before both, and before Task 125's rehearsal passes.

## D-170 — Stage 3 live participants: whose capital, and who may trade live (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** "Users keep control" could mean the owner alone, invited
users or every consumer user. Stage 2's surfaces are operator-only
(`MANTUA_OPS_KEY`), partly because venue data is operator-only under
D-139 condition 2; Mantua's own market data has no such restriction.
Eligibility is attestation-only with no geofence (D-122), and counsel
(D-012) is deferred. Real-money event contracts for other people are the
point where that deferral matters most.

**Options.**

1. **Owner-only pilot:** the owner's own accounts and USDC, small caps,
   operator-only screens. Others stay on paper.
2. **Invited allowlist:** named users, each enabled by the owner, with
   pilot caps.
3. **Every consumer user,** behind `LIVE_EXECUTION`.

**Recommendation: 1 for Stage 3.** Options 2 and 3 are separate owner
decisions after the gate passes, and each should follow counsel (D-012)
on running real-money event contracts for other people, and a fresh look
at the geofence question in D-122.

**Consequences if accepted.** The control surface (Task 123) is built
for any account holder but served operator-only during the pilot. The
gate's pilot uses the owner's accounts only. The pilot measures control,
not profit: with no approved signal (D-163) it is expected to lose about
its costs.

**Owner sign-off (2026-11-24).** Option 1, an owner-only pilot on the
owner's own accounts and USDC, as recommended (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)"). Opening live trading
to anyone else stays a separate decision after the gate.

## D-171 — Stage 3 custody and signing: who holds the keys for live orders (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** Two wallets exist (D-008, D-110): the user's Privy embedded
wallet (the user holds the key) and the agent's Circle
developer-controlled wallet (Mantua holds the key). Privy also offers
delegated (server-side) signing, which lets an app sign for a user's
wallet within a policy; Mantua does not use it today. The architecture's own audit says server checks on
the user's wallet are advisory, because the user holds the key.

**Options.**

1. **The holder signs every order from their own wallet; the agent wallet
   spends only what the holder moves into it, within the mandate.**
2. **A Privy server-side signer** lets Mantua sign orders for the user's
   own wallet within a policy.
3. **Everything through Circle wallets** (Mantua custody of all trading
   balances).

**Recommendation: 1.** It keeps the user's own funds under the user's
key, which is the plainest form of "users keep control", and keeps
Mantua's custody to what the user deliberately delegates. Options 2 and
3 widen Mantua's custody and are not needed for an owner-only pilot.

**Consequences if accepted.** Task 119 builds the transaction for the
user to sign, or submits it from the agent wallet under a mandate. Task
116 links each live account to one address, proven by a signature.
Withdrawal from the agent wallet goes only to the holder's verified own
address. Gas: Arc gas is USDC; the agent wallet is sponsored by the
existing Gas Station policy, and the user's path pays its own gas unless
the owner turns on the paymaster (D-111, off today).

**Owner sign-off (2026-11-24).** Option 1: the holder signs every order
from their own wallet, and the agent wallet spends only what the holder
moves into it, within the mandate. As recommended (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)").

## D-172 — Stage 3 agent authority: what the agent may do with live money (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** Stage 2's rule is "orders are the owner's; no agent places
one" (Task 027). Older surfaces let the agent act with less: the
execution gate (Task 055) confirms per action, and armed hedging
strategies (B9) close positions from the agent wallet on a trigger. D-150
allows an unprompted agent only on paper, behind a double opt-in.

**Options.**

1. **Prepare only:** the agent prepares previews; the holder confirms and
   submits every live order.
2. **Submit with per-order confirmation:** the agent may submit an order
   from the agent wallet, inside a mandate, only after the holder confirms
   that order's preview.
3. **Standing mandate:** the agent submits within a mandate without
   per-order confirmation (as B9 strategies do).

**Recommendation: 2, with 1 as the pilot's starting point.** Per-order
confirmation keeps the Task 028 rule unbroken and is what "users keep
control" asks. A standing mandate (3) is a later decision after the gate,
with its own evidence.

**Consequences if accepted.** Task 117 builds mandates with a
"confirmation required" field fixed to true in Stage 3. B9's armed
closes (S-4) and the combo cron (S-7) either come under per-order
confirmation or stay off for live money (D-175). The agent never holds
a tool that writes a mandate, limit or switch.

**Owner sign-off (2026-11-24).** Option 2, with option 1 as the pilot's
starting point: the agent submits from the agent wallet only after the
holder confirms that order's preview; no standing mandate in Stage 3. As
recommended (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)").

## D-173 — Stage 3 live limits and pilot caps (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** The risk policy (`docs/risk/policy.json`, version 2) holds
percentage limits and drawdown responses, with no capital floor. Task 026
says the execution layer enforces limits again. Percentages alone do not
bound a pilot's loss in dollars. The existing per-wallet daily cap
($500 user, $100 agent) is separate and does not read the policy.

**Options.**

1. **Add a `live` section to the policy** with absolute caps per order,
   per day and in total at risk, applied on top of the percentages; users
   may tighten, never loosen.
2. **Percentages only,** with a small starting balance doing the
   bounding.
3. **Keep the per-wallet daily cap as the only dollar limit.**

**Recommendation: 1,** as a new policy version that only tightens, so it
takes effect at once; any later raise follows the existing rule (the
owner's confirmation plus 24 h). Suggested pilot values, for the owner to
set or change: $25 per order, $100 per day, $250 total at risk, and a
capital floor at the pilot's starting balance less $250. The per-wallet
daily cap stays as a second, independent stop.

**Consequences if accepted.** Task 118 reads the new section; the
gate's check 2 audits every live order against the version in force at
its time. The agent does not write the policy file.

**Owner sign-off (2026-11-24).** Option 1, as recommended (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)"), with the
suggested values (owner: "Use the suggested values (Recommended)"):

- $25 per order;
- $100 per day;
- $250 total at risk;
- the capital floor is set when the pilot account is funded.

`docs/risk/policy.json` is not edited by this decision. Task 118 adds
the `live` section as a new policy version; adding limits only tightens,
so it takes effect at once and is recorded then.

## D-174 — Stage 3 kill switches, automatic halts and withdrawals (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** `MANTUA_KILL_SWITCH` (deploy-time) and the runtime key
`mantua:kill-switch` block every write method, agent sends included,
and one GET cron (strategies). The GET crons for combos, resolution,
live-sync and the paper loop keep running with it on; the architecture
rates the switch "REFACTOR". `STRATEGIES_KILL_SWITCH` disarms hedging.
No switch is held by a user.

**Options.**

1. **Three levels:** global (owner), per account (user), per mandate
   (user), plus automatic halts on named triggers (reconciliation
   difference, stale data at execution, the 30% drawdown response or a
   loss limit, an unrecognised order failure, a resolver dispute on a held
   market). Each stops new live orders only, never forces a trade, and
   never blocks the holder's withdrawal to their own address or a
   redemption. A human resets every halt.
2. **Global only,** extended to cover every money loop.
3. **As today.**

**Recommendation: 1.** "Users keep control" needs a switch the user
holds, and a stop that can trap funds is a loss of control. Automatic
halts fail closed: if the runtime key cannot be read, new orders stop.

**Consequences if accepted.** Task 120 extends the global switch to the
Stage 3 path and to every GET money loop (or lists each exemption with
its reason, such as resolution, which must keep running for withdrawals
to be redeemable), and exempts the holder's own withdrawal and
redemption. The gate drills each level in production.

**Owner sign-off (2026-11-24).** Option 1: three levels plus automatic
halts, each stopping new live orders only, never forcing a trade and
never blocking the holder's withdrawal or a redemption, with a human
resetting every halt. As recommended (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)").

## D-175 — Stage 3 and the older consumer surfaces: in scope, reused or retired (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** Nine surfaces predate Stage 2 (inventory S-1 to S-9 in
`docs/tasks/stage-3-plan.md`). None uses the Stage 2 risk policy,
preview or ledger. Some already move real value on Arc, or will when
markets open.

**Recommendation per row** (each the owner's call):

| Row | Surface                                  | Recommendation                                                                                                                                                                                                                                                                                                                | Consequence                                                                                          |
| --- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| S-1 | User trading on Mantua's Arc markets     | **In scope:** route through the Task 028 preview, the execution-time checks and the ledger before markets open to anyone                                                                                                                                                                                                      | The consumer ticket becomes the Stage 3 path; the calldata routes require a preview id               |
| S-2 | Circle agent wallets and spending policy | **Reused:** wallet provisioning, Gas Station and the daily cap stay; `agent_policies` becomes the mandate's read model or is folded into it                                                                                                                                                                                   | One set of agent limits, read from the mandate and the policy                                        |
| S-3 | Agent execution gate and trade recovery  | **Reused:** keep the confirmation id and the pending-row recovery; replace its preview with Task 028's                                                                                                                                                                                                                        | One preview per order                                                                                |
| S-4 | Automated hedging (B9)                   | **Off for live money in Stage 3;** paper only until a standing-mandate decision (D-172 option 3)                                                                                                                                                                                                                              | `STRATEGIES_KILL_SWITCH` stays on for live; armed strategies wound down by their holders             |
| S-5 | In-play trading                          | **Pregame only for opening orders:** an order that opens or adds to a position is refused after kickoff, because Stage 2 has no in-play EV or call basis (D-149). An order that only reduces a position stays allowed in play, its preview saying there is no in-play basis. The market's own in-play semantics are unchanged | Task 119 checks kickoff against the order's direction; a holder can always reduce risk during a game |
| S-6 | Consumer paper loop                      | **Retired** once Stage 2's paper engine covers its users, with its history kept; until then, labelled as separate                                                                                                                                                                                                             | One paper system                                                                                     |
| S-7 | Combos                                   | **Out of scope** for live money in Stage 3; its cron brought under the kill switch                                                                                                                                                                                                                                            | No combo live orders in the pilot                                                                    |
| S-8 | Institutional custody                    | **Out of scope;** unchanged                                                                                                                                                                                                                                                                                                   | Revisited only if institutions are a Stage 3+ user group                                             |
| S-9 | x402 buying and selling                  | **Out of scope;** unchanged (Mantua's own small spend, D-114)                                                                                                                                                                                                                                                                 | None                                                                                                 |

**Consequences if accepted.** Task 124 carries out each row; the gate's
check 11 lists any surface kept out of scope, with its state. Until S-1
is routed, markets should not open to anyone but the owner's pilot.

**Owner sign-off (2026-11-24).** Every row as recommended in the table
above (owner, 2026-11-24: "sign off the Stage 3 plan"; on D-169 to D-175: "Accept all recommended (Recommended)").

## D-176 — Stage 3 plan and gate method adopted (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: signed off.** The agent prepared this and stopped. On
2026-11-24 the owner accepted the recommendation.

**Context.** `docs/tasks/stage-3-plan.md` sets Stage 3's scope, Tasks
115–126 and the gate's pre-registered method (Task 126: completion and
integrity audits, a live pilot with rehearsal-only scenarios, an
independent review, and pass, conditional and fail rules). It waits on
the Stage 2 gate's sign-off and readiness list (`docs/stage-3-readiness.md`,
after the live week of 2026-11-26 to 11-30).

**Options.**

1. **Adopt as written,** with D-169 to D-175 as signed, and merge the
   readiness list into the plan before any task starts.
2. **Adopt with changes** the owner names.
3. **Hold Stage 3** until the 2026 regular season ends and the Stage 1
   re-review is done.

**Recommendation: 1,** after the Stage 2 gate is signed off. Two
questions are left open in the plan for the owner at the gate's start:
the pilot's dates and minimum sample (suggested: two NFL weeks and at
least 20 live orders, whichever is later), and whether an external
security review of the execution path is required before the pilot
(D-003's recommendation; the launch audit gate was signed off without
one).

**Consequences if accepted.** Tasks 115 and 116 may start; no order path
(119) starts before 117, 118 and 120 are merged; nothing touches Arc
Mainnet before Task 125 passes; every switch stays the owner's.

**Owner sign-off (2026-11-24).** Option 1, adopted as written with
D-169 to D-175 as signed (owner: "sign off the Stage 3 plan"; timing:
"Signed now, tasks wait (Recommended)"). The precondition stands: no
Stage 3 task starts until the Stage 2 gate (Task 029) is signed off and
`docs/stage-3-readiness.md` is merged into the plan's readiness table.
Two questions stay open for the start of the gate: the pilot's dates and
minimum sample, and whether an external security review of the execution
path is required.

## D-177 — Task 029 finding F5-1: the two Kelly caps in the sizing settings are risk limits, under the loosening rule (draft 2026-11-23; signed off by the owner 2026-11-24)

**Status: ✅ ACCEPTED — option A.** Owner, 2026-11-24 (UTC): "A: both into
policy".

**Context.** The Stage 2 gate (Task 029, integrity check 5) found two
bankroll-fraction caps in `docs/sizing/risk-settings.json` (version 1),
outside `docs/risk/policy.json`:

- `totalKellyBudget` (0.10): the most of capital all new stakes on one
  slate may take together, applied in `server/src/lib/sizing/slate.ts`
  beside the day, week and NFL-exposure room;
- `maxKellyStake` (0.10): the full-Kelly stake is never taken above this
  share of capital, applied in `server/src/lib/sizing/size.ts`; its stated
  purpose is that Kelly is jumpy near 1¢ and 99¢.

Task 026 made the policy the one source of limits and put every
loosening under the owner's confirmation, a note and a 24-hour delay. It
moved only the six position limits, so a raise of either cap today takes
effect as soon as a new settings version is valid, with no confirmation
or delay. `server/src/lib/risk/policy.test.ts` checks only the six moved
keys, so it does not notice them.

**What either cap can do today.** Neither binds at the current values.
The per-position limit (2%) is below `kellyFraction × maxKellyStake`
(0.25 × 0.10 = 2.5%), so every stake the Kelly ceiling would cut is cut
further by the policy. The slate budget (10%) equals the daily limit
(10%), and the daily room is never larger than that. A raise of either,
on its own, therefore lets no stake past a policy limit. The gap is
latent: it opens once the policy itself is loosened (through the 24-hour
rule) and these caps become the binding ones.

**Options.**

| Option | What changes                                                                          | Consequences                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | Both move into the risk policy as limits, under the loosening rule                    | A policy version 3 with every version-2 limit unchanged plus the two caps at 0.10. Adding a limit only tightens, so it is in force at once. A sizing settings version 2, without the two, starts at the same time; version 1 keeps them for sizing as of earlier times, so past slates still reproduce. The sizing reader refuses them in any version the policy covers; the loosening rule and its tests cover them. One source of limits, no classification left to argue at the gate re-run |
| B      | Both stay as sizing-method settings, documented as not limits                         | No code or data change. A test and the settings note say they are method, not limits, and that the policy's per-position and daily limits bound every stake whatever their values. A raise stays ungated; harmless now, but the gate's single-source check relies on that reasoning rather than on the rule                                                                                                                                                                                    |
| C      | Only `totalKellyBudget` moves into the policy; `maxKellyStake` stays a method setting | `totalKellyBudget` is applied exactly like the day and week limits (a share of capital in the slate's limit list), so it reads as a limit; `maxKellyStake` is a guard on the Kelly formula near 1¢ and 99¢, below the per-position limit. Same mechanics as A for the one cap and as B for the other. Draws the line by purpose, which is one more rule to keep in mind                                                                                                                        |

**Recommendation: A.** Both are shares of capital that cap what Mantua
would stake, which is what the policy is for. A closes F5-1 without a
classification argument, costs one policy version and one settings
version with unchanged values, and makes any later raise wait 24 hours
with the owner's confirmation and note. C is a reasonable alternative if
the owner prefers to keep the Kelly formula's own guard with the method.

**Related, outside this decision.** The gate also noted `kellyFraction`
(0.25), the base the policy's drawdown `kellyMultiplier` scales, and the
settings file's `mode` (`no_trades`); raising either is not gated by the
24-hour rule. They are method settings under every option above; the
owner may want them reviewed separately.

**Values.** No value changes under any option: both caps stay at 0.10.

**Decision (owner: "A: both into policy").** Both caps are limits in
`docs/risk/policy.json`.

**As implemented.**

- **Policy version 3** (recorded and in force 2026-11-24T02:00Z) holds
  every version-2 limit unchanged plus `totalKellyBudget` 0.1 and
  `maxKellyStake` 0.1. Versions 1 and 2 are untouched; a version that
  does not name a cap has it unset (null). Raising or removing either is
  now a loosening (`server/src/lib/risk/changes.ts`).
- **Sizing settings version 2** (valid from the same moment) holds every
  version-1 setting except the two caps. Version 1 keeps them, so sizing
  as of an earlier time reproduces.
- **The sizing reader** (`server/src/lib/sizing/kelly-caps.ts`, used by
  `sizing/settings.ts`) takes both caps from the policy in force at
  as_of, which is where `slate.ts` and `size.ts` get them. It refuses a
  settings version that defines a cap the policy sets at that version's
  start. If a confirmed policy version ever removes a cap, sizing throws
  rather than size without a ceiling.
- **Tests:** `server/src/lib/risk/kelly-caps.test.ts` (new) and the
  single-source test in `risk/policy.test.ts`.

## D-178 — The NFL win probability Mantua shows is the market consensus; the estimator keeps being scored in the background (owner, 2026-11-26)

**Status: ✅ ACCEPTED.** Owner, 2026-11-26: "Show the market consensus as
Mantua's probability." It takes effect when the owner turns the slot's
kill switch on (below). Until then the deployed estimator is still served.

**Context.** The owner read the Cowboys–Eagles analysis as a user. Mantua
showed Dallas at 70.7% against the market's 79.2%, and the card suggested
paper trading the Eagles. The gap is the known bias, not a view: the
estimator shades heavy favourites down (D-144, D-155).

**Evidence on 2026-11-26** (`/api/calibration`, interim, small samples).

- **Settled chat views.** 39 views: estimator Brier 0.191, reference 0.148.
- **Shadow record.** 43 paired games. In the 75–100% favourite band (8
  games, all won): sportsbook 83.6%, shadow Elo 81.7%, estimator 74.7%.
- **Earlier work.** D-154 removed most of the bias (slope 1.60 to 1.09).
  The 80+ band stayed about 15 points low. Three calibrators were rejected
  (D-155). No model passes the Task 007 gate, so the consolidated
  probability is already the market (D-160).

**Options put to the owner.**

1. Promote shadow Elo. The pre-registered criteria need 849 scored games
   per decision time and a full season; it has 43. This would need a new
   version of the criteria and the owner's typed promotion.
2. Serve the market consensus. `docs/shadow-promotion-criteria.md` §5
   names this as the owner's alternative.

**Decision.** Option 2. Nothing is promoted and the criteria are
unchanged. The estimator stays registered as the production model with
the kill switch on, so `restore` (the owner, at a terminal) brings it
back. A model reaches users again only through the lifecycle (D-162).

**As implemented.**

- **The mechanism is the existing kill switch** (D-162). Every user path
  goes through `analyzeMarket`, which reads the slot: chat analysis,
  slate, probability gaps, research dossier, market page and the paper
  loop.
- **The matchup brief** (`matchup-brief.ts`, `consensus`). It labels the
  probability "the market consensus", reports no gap, drops the model
  bias and calibration lines, and assesses Pass. A book-against-pool
  difference is not treated as Mantua's gap. Either side can still be
  paper traded by the user.
- **The forecast ledger.** While the consensus is served, user views are
  not recorded: no model forecast was formed, and a row would score the
  market against itself under the model's name.
- **The legacy checkpoint** (`legacy-checkpoint.ts`,
  `evaluateEstimator`). It reads the estimator itself whatever the slot
  serves, so the legacy side of the shadow Elo comparison (D-134) keeps
  recording. The hourly lifecycle recorder is unaffected: the kill switch
  changes serving, not model states.

**Consequences the owner accepted or should know.**

- No model gap means no "Paper trade" assessment, so the automatic paper
  loop places nothing while this holds.
- "Biggest probability gaps" and the slate show no Mantua gap. Venue
  figures still compare the sportsbook line with Polymarket and Kalshi.
- `production_slot_market_consensus` stays critical in `/api/ops/alerts`.
  The pager probe does not read it, so nothing pages.
- "Forecast calibration" reads "not applicable (market consensus)".

**The owner's step, after this change is deployed.**

```bash
npm run lifecycle -w @mantua/server -- kill actor=<you> reason="D-178: serve the market consensus"
```

Run it only once the code above is live: before that, the ledger would
record the market's number as the estimator's.

## D-179 — The estimator is restored only if it rates heavy favourites correctly and scores no worse than the sportsbook (owner, 2026-11-29)

**Status: ✅ ACCEPTED, the rule and its three thresholds.** Owner,
2026-11-29: "ONLY restore the estimator if it balances the ratings, before
it rated heavy favorites too low and scored worse than the sportsbook and
that was making the model wrong for the probability." The thresholds below
were proposed by the agent; the owner signed them off the same day: "Yes,
accept the restore rule numbers". Changing them is a new recorded decision.

**Context.** Since D-178 the slot's kill switch is on and Mantua shows the
market consensus. `restore` lifts the switch and puts the previous
production model, the estimator, back. Until now it needed only the
owner's typed approval. The estimator's known faults are the two the owner
names: on the market's 80%+ favourites it gave 0.68 where 0.92 won
(D-155; on the live record's 8 games in the 75–100% band it averaged 74.7% against the sportsbook's 83.6%, and all 8 won), and
its Brier score on the public report was 0.191 against the sportsbook's
0.148.

**Decision.** `restore` is refused, and nothing is written, unless the
model it would put back passes all three checks on its own scored record,
at both decision times (kickoff − 24 h and kickoff − 1 h):

1. **Enough heavy favourites to judge:** at least 30 scored games the
   market made an 80%+ favourite (either side). About one game in five is
   one, so this is roughly 150 scored games.
2. **Balanced on them:** the bootstrap interval of forecast − outcome on
   those games includes 0. This is the definition of the favourite bias
   the promotion criteria already use.
3. **Not worse than the sportsbook:** mean log loss minus the consensus's
   at the same decision time is at most +0.002, the promotion criteria's
   "not worse" tolerance.

The owner's typed approval is still required after the check passes. The
check applies to whatever model a restore would put back, not only to the
estimator. A changed estimator is a new version: it starts its own shadow
record and comes to production by promotion, under the existing criteria.

**Implementation.** `server/src/lib/lifecycle/restore-readiness.ts` (pure,
tested), enforced in `server/src/scripts/lifecycle.ts`. A new command,
`restore-check`, prints the evidence and writes nothing.

**Consequences.**

- With the record as it stands the estimator cannot be restored: it has
  too few heavy-favourite games and the ones it has show the bias.
- There is no override flag. If production must come back sooner, that is
  a new decision changing this rule.
- The rule keeps a biased model out. It does not make any model better
  than the market: no model tested so far is (D-160, Task 007).

## D-180 — The price-gap test is stopped at its interim result, with no verdict (owner, 2026-11-29)

**Context.** On 2026-11-29 the owner asked for a reproducible edge. Every
forecast tested so far ties or loses to the closing line (D-153, D-155,
D-156, D-160, Task 007), so the untested place was price: Polymarket
quoting a game away from the sportsbook consensus by more than it costs
to trade. A test of that was pre-registered
(`docs/benchmarks/price-gap-2026-11-29/pre-registration.md`, committed
alone before any code for it existed) and run once, read-only, on
production (workflow `price-gap`, run 46326763277).

**The result.** Interim, no verdict. Of 22 settled games, 2 could be
evaluated at kickoff − 24 h and 3 at kickoff − 1 h, and none produced a
trade at the primary threshold (net edge of 1 cent per contract after
every cost). The plan needs 100 trades at each decision time before
anything is read. In the five evaluated pairs the gap before fees was
between −0.2 and +1.4 cents against a taker fee of 1.0 to 1.25 cents.
The full result is `docs/benchmarks/price-gap-2026-11-29/result.md`.

**Decision (owner, 2026-11-29: "Stop the test").** The test stops here.

- No more data is collected for plan `price-gap-2026-11-29` and no
  reading is taken. Its status is "stopped, no verdict".
- The `price-gap` workflow runs only when dispatched by hand. Nothing
  schedules it and a merge does not start it.
- The code and the plan stay in the repository as the record. Neither is
  edited.

**Consequences.**

- This is not evidence that no price edge exists. Five game-and-time
  pairs cannot show that, and the result says so. It is also not evidence
  that one does.
- Asking the question again is a new pre-registration with a new plan
  id, counting only games that kick off after its own commit.
- Two operational facts the run found stand on their own and are not
  acted on by this decision: the scheduled Sunday feed run starts hours
  late, and the consensus is often more than 90 minutes old at the
  decision times.
- D-163 is unchanged: there is no approved signal.

## D-181 — The Mantua score is the quarterback-aware model, shown with its edge (owner, 2026-12-07)

**Context.** In the beta session of 2026-12-06 the tester's main complaint
was that nothing gave him one number per market: Mantua's probability
matched the sportsbook exactly (60.8% against 60.8%, "No Mantua model is
active"), because the kill switch has served the market consensus since
D-178. Beta iteration 5 asks for a Mantua probability produced by a model
on every market, the gap to the market price shown as the edge, and one
calculation for every market.

**Decision (owner, 2026-12-07: "use the quarterback-aware model for
iteration 5").** The Mantua score is `v_adjustments` (team rating from
results, home field, starting quarterbacks), the model made servable by
PR #318.

- The score is a display decision, separate from the production slot.
  The lifecycle log is not written: no promotion, no restore, the kill
  switch stays on, and `v_fix_structural` stays the registered production
  model. D-162, D-178 and D-179 are unchanged.
- With the switch `MANTUA_SCORE=1` the user-facing NFL analysis serves the
  score model's stored current forecast, by the same rules a store-served
  production model is served under (same row, 36-hour age limit, kickoff
  check). A game with no current forecast shows the market consensus and
  says why. The model must be registered in the lifecycle log in shadow or
  production: a retired version is never shown.
- The edge is Mantua's probability minus the market's for the same team,
  in percentage points: against the Mantua pool price when the game has
  one, else the sportsbook line with the vig removed. `GET
/api/markets/scores` gives the model's number for every upcoming game;
  the markets page, the market page, the chat cards and the comparison
  page all compute the edge from it the same way.
- The hourly `calibration-live` job keeps the forecasts current when the
  repository variable `MANTUA_SCORE` is `1`.

**What it is not.**

- D-163 is unchanged: there is no approved signal. The edge is not a
  qualified edge, the suggestion stays "hold", the paper loop places
  nothing on it, and sizing, EV and trade calls do not read it.
- It is not evidence the model beats the market. On every benchmark so
  far it ties or loses to the closing line (D-153, D-155, Task 005, Task
  007). The text beside every edge says it is a difference between a model
  and a price, not a guarantee and not advice.
- It does not meet, replace or shorten the promotion criteria
  (`docs/shadow-promotion-criteria.md`): the model's shadow record keeps
  running under the same frozen version.

**Turning it on and off.** Both switches are the owner's: `MANTUA_SCORE=1`
in the Vercel production environment (the app) and as a GitHub Actions
repository variable (the hourly job). The first forecasts appear with the
next hourly run. Removing the Vercel variable turns the score off within
one deploy; the market consensus is shown again.

## D-182 — A paper trade with no Mantua market is priced from Polymarket or Kalshi, then from the sportsbook line; Kalshi may price and be stored on a paper fill (owner, 2026-12-13)

**Context.** The owner's spec "Paper Trading: External Market Data
Fallback" (2026-12-13, P0 for the private beta) asks that paper trading
not depend on an active Mantua market: Mantua first, then Polymarket and
Kalshi, then the sportsbook consensus as an indicative price. The spec was
written without the source. Reading it against the code showed:

- The chat's paper trade is Task 109 (`mantua_paper_trade`, the `paper_*`
  tables, D-145), not Task 027. It already filled with no Mantua market,
  from the sportsbook line; it was refused only when the game had no line
  ("This game has no price yet.").
- Polymarket and Kalshi were already read free and shown to users (D-148,
  the comparison page), and matched to a game by teams and kickoff.
- The spec stores the reference market's id, price and time on each paper
  trade. D-139 and D-164 say Kalshi data is not stored without written
  authorization, and keep stored Polymarket rows operator-only.

**Decision (owner, 2026-12-13).** Asked whether fills should come from
Polymarket only, with Kalshi shown and never stored, the owner chose:
"Allow Kalshi fills too."

1. A paper trade is priced in this order: Mantua's own quoter when a pool
   quotes; otherwise the better all-in price of the matched Polymarket and
   Kalshi moneylines, at that venue's best ask (buy) or bid (sell) with its
   recorded fee; otherwise the sportsbook line, labelled indicative and
   never called executable.
2. Each paper fill stores its source, the outside market's id, the
   reference price, when that price was read, the fill price, how the
   market was matched, the slippage, `execution_mode = paper` and the
   pricing method (migration 0062). This is the stored use of a Kalshi and
   a Polymarket price the owner approved here: one price per paper fill,
   on the user's own simulated trade, shown back to that user. It is not
   continuous storage and not benchmarking; D-164's items on the Task 012
   recorder, Kalshi's websocket and `VENUE_DATA_ENABLED` are unchanged.
3. A position keeps the market that opened it: it is added to, marked and
   exited at that same market's price, and when that market cannot be read
   the mark is unknown, never another source's price.
4. Only the same contract is matched: the moneyline for the same two
   teams and game. A stale read (over two minutes), a market not taking
   orders, a missing ask, a placeholder book or a game in a different
   state is refused. Two venues' prices are never averaged.
5. Order book depth is not read. The fill is at the top of the book, the
   depth is recorded as not read, and a stake above the liquidity
   Polymarket reports is refused.

**Confirmed (owner, 2026-12-14).** On 2026-12-13 the owner had answered
the Kalshi question only, and this entry assumed the rest. The owner has
since answered on a question card:

- Kalshi: "Allow Kalshi fills". Kalshi can be the fill venue, and its
  market id, price and time are stored on the user's own paper trade.
  This is the written authorization for that storage, for the user's own
  paper fill only.
- Polymarket: "Yes, approve". The Polymarket market id, price and time
  are stored on the user's own paper fill and shown to that user only.
  This was an assumption here until now.
- Depth: "Fill at the ask". The fill is at the venue's ask, depth is
  recorded as not read, slippage is the spread only, and no new data is
  read (item 5). As built, the stored slippage is the distance from the
  mid price to the fill price, which is spread and nothing else.

**Not answered.** The owner skipped the question about the exact error
they saw and the game it was on. The fix went by the code: the one case
found is a game with no sportsbook line. Not put to the owner: a paper
position settles by the common tie rule (see Consequence), since all
three venues pay a tie the same way; this is the author's choice and
open to objection.

**Consequence.** Task 123. No owner switch changes; no live trading code
changes; nothing here places an order anywhere. Settlement is unchanged:
all three pay a tie at 0.50 (`docs/venues/`).

## D-183 — Every listed league gets the NFL market experience: soccer as three yes/no markets, a market only where a sportsbook line exists, college included, the Sports Agent extended under a new model version (owner, 2026-12-15)

**Context.** The owner's spec "Multisport Market Feature Parity"
(2026-12-15) asks that every supported league get what the NFL has: real
trading, paper trading, combos, agent research, positions and settlement,
in the existing NFL interface, with nothing redesigned and no price,
probability or liquidity made up. It replaces the "facts only, no odds"
call of 2026-12-14 for these leagues and the standing rule that no
schedule league has a market.

The audit of the NFL pipeline found what stops a market on another league
today: the contracts are two-outcome, so a soccer draw could only void;
the other leagues had no stored price source, so a pool would open at
50/50; settlement reads raw scores and knows nothing of extra time or
shootouts; and the market code, the paper quote, the combo rules and the
agent's tools each carry their own NFL-only list.

**Decision.** Four questions were put to the owner, who chose:

1. **Soccer draws: three yes/no markets a game.** Home wins, Draw, Away
   wins, each its own market on today's binary contracts. A draw settles
   Draw as YES and both sides as NO. No new contract.
2. **A market opens only where a sportsbook line exists for the game.** A
   game without one shows the existing "No market for this game yet"
   state. No pool opens at 50/50 from a guess.
3. **Every league gets real markets, college included.** The owner
   accepted the seed float (about 10 USDC a market; a busy college
   basketball day is around 100 games).
4. **The Sports Agent is extended to every league and takes a new forecast
   model version.** Its prompt and tools are hashed into that version, so
   its scored forecast record starts again from the change.

**What this rules out.** A market priced from a model, a spread formula or
an even split. A soccer market that voids on a draw. A separate interface
for the other leagues. Editing the other frozen model families: only the
agent's own version may change.

**What stays the owner's.** Turning on real on-chain market creation for a
league spends the operator's USDC. It is built behind a switch that is off,
and the owner turns it on.

**Consequence.** Built in phases, one pull request each:

1. The sportsbook line on every schedule league's game, from the schedule
   feed, stored and served as a labelled reference (migration 0075). No
   market opens. _(this change)_
2. Market planning from stored games with a line: two markets a game,
   three for soccer, behind the creation switch. _(built, off:
   `SCHEDULE_MARKET_LEAGUES`, `GET /api/cron/schedule-markets`)_
3. Settlement by each sport's rules, from the stored final: overtime and
   shootouts, and for soccer the result the 013 rules name. _(built: a
   soccer game past regular time is held for a person, because the
   90-minute score is not stored)_
4. The NFL page and matchup layout for every league, with the existing
   unavailable states where a game has no market. _(built: prices on the row, the Draw side,
   the NFL ticket and the NFL market page on every league's page, and
   positions that name and close a Draw)_
5. Paper trading, combos, discovery and deep links for every league.
   _(built: paper trading, combos, discovery, past markets and the live
   glance, with the Draw)_
6. The Research tab and the Sports Agent for every league (new model
   version). _(built: no Mantua model covers these leagues, so their
   Research and the agent's analysis carry the side's market price, the
   sportsbook line and the stored facts, with no Mantua probability and
   no forecast row; the agent searches, trades, sells and paper trades
   every league, the Draw as outcome 2; the changed prompt and tools give
   the agent a new model version)_
7. Browser tests of parity for each league, and the NFL regression run.

The sportsbook line is the book's posted moneyline with the vig removed,
read through the same feed the NFL line comes from (D-168). It is a
reference, not a Mantua forecast.

## D-184 — The outcome-test target is 1,470 games, for games grouped by week (owner, 2026-12-16)

**Context.** The prospective targets in D-163 C-4 (and evaluation plan
007 §8) came from a power study that treated every game as independent.
Games in the same NFL week share news, weather and the market's mood. The
study was re-run on the same development data with the season-week as
the cluster (`docs/benchmarks/power-clustered-2026-12-16`, EXP-031,
PR #481).

| Test                                     |   Was | Median design effect | Largest | Grouped target |
| ---------------------------------------- | ----: | -------------------: | ------: | -------------: |
| Outcome tests (combination gain 0.005)   | 1,385 |                1.067 |   1.261 |    about 1,469 |
| Market more reliable (log-loss gap 0.02) |   849 |                1.008 |   1.201 |      about 856 |
| Closing line value (slope 0.03)          |   300 |                0.800 |   1.404 |            300 |

**Decision (owner, 2026-12-16: "Raise to 1,470").** The outcome-test
target is **1,470** games per decision time. Market-more-reliable stays
849 and closing line value stays 300. The median design effect is used,
not the largest.

**Consequences.**

- `TARGETS.outcome` in `server/src/lib/evidence/prospective.ts` is 1,470;
  the weekly prospective report reads "interim (n of 1470)".
- Still about five seasons per decision time. No result read so far was
  powered under either number, so no verdict changes.
- Earlier reports (the Stage 1 gate and evidence reports) keep 1,385 as
  the target in force when they were written.

## D-185 — Sportradar NFL is cleared in the data-source registry: agreement signed, plan paid (owner, 2026-12-16)

**Context.** The registry (`server/src/lib/data-sources/registry.ts`)
listed `sportradar-nfl` as `needs_owner`: agreement unsigned, commercial
use not permitted, paid but not approved (D-102, OD-2). Yet the NFL is
served from Sportradar whenever `SPORTRADAR_API_KEY` is set. Track D4
(#483) began checking the registry at ingest and settlement, logging the
mismatch and refusing only under `DATA_USE_ENFORCE=1`.

**Decision (owner, 2026-12-16).** Asked whether the agreement is signed,
whether the plan is paid and which uses to clear, the owner answered:
signed, paying, and storing, display and model training.

**Recorded.** `sportradar-nfl`: licence "commercial agreement (signed,
per the owner 2026-12-16)", commercial `permitted`, status `in_use`,
cost `paid_existing`, uses `ingest_store`, `display`, `model_training`.
Redistribution is not approved.

**Consequences.**

- Both NFL providers pass the D4 check, so turning on `DATA_USE_ENFORCE`
  no longer moves the NFL off Sportradar.
- The agreement text is not in the repository, so its terms (attribution,
  storage limits, display conditions) have not been read here; this entry
  rests on the owner's statement.
- OD-2's "sign or drop" half is settled; whether "Sports Trader" is
  Sportradar stays as recorded in OD-2.

## D-186 — A6 second source: Sportradar and ESPN check each other's NFL finals (owner, 2026-12-16)

**Context.** DM-107 asks for a second, independent source so that a final
is corroborated before it settles. The `SecondaryProvider` slot was empty,
so every NFL settlement ran under the `single-source` policy (gap analysis
item A6). D-185 cleared Sportradar the same day.

**Decision (owner, 2026-12-16).** Of three options (the two cleared feeds
checking each other, The Odds API's scores endpoint, a new vendor), the
owner chose the two cleared feeds.

**Built (`server/src/routes/cron-resolution.ts`).**

- The second source is the next feed in the league's chain after the one
  that served the slate: ESPN when Sportradar served.
- With it, the planner's `dual-source` policy applies. Agreement resolves.
  A disagreement, a game missing from the second slate or a game not yet
  final there holds the game.
- With no second source, settlement is `single-source`, as before:
  - the second feed fails, which is logged as an error;
  - ESPN served because Sportradar was down or unset;
  - a `?dates=` backfill, since only ESPN reads past dates.
- The sweep's output names the second source on each pass.

**Consequences.**

- The two feeds are independent of each other. Sportradar is the NFL's
  licensed feed and ESPN is its own.
- A game that drops off one feed's current slate before both are final is
  held. A `?dates=` backfill settles it single-source.

## D-187 — Settlement signing: Circle wallet signer, offline owner operator, attestations after review (owner, 2026-12-16)

**Context.** One hot key does everything today: `MARKET_SIGNER_PRIVATE_KEY`
would be the Resolver signer, the operator, the hook keeper and the seeder,
and `marketSignerWallet` refuses any key that is not the deployer key. The
variable is not set in production, so no on-chain settlement runs. The
Track A threat model (`docs/security/key-separation-threat-model.md`) left
three questions for the owner.

**Decision (owner, 2026-12-16).**

1. **Signer** (freeze, resolve, void): a Circle developer-controlled
   wallet, with a policy limited to the Resolver. The raw signer key never
   sits in an env var. Chosen over the raw deployer key in Vercel (G-017 as
   planned) and over a cloud KMS.
2. **Operator** (rotates the signer; recovery): the deployer key
   (`0x4EF8…12C3`, keystore `mantua-deployer`), kept offline and used only
   to rotate the signer. Chosen over a 2-of-3 multisig.
3. **Signed attestations** (bound to chain id, contract, market id,
   outcome, rule hash and nonce): planned for after an independent
   contract review, as the strategy requires for any contract change.
   Track D's evidence hashes record what each settlement saw meanwhile.

**Consequences.**

- G-017 changes. `MARKET_SIGNER_PRIVATE_KEY` is no longer set to the
  deployer key for settlement.
- Still to do, in the threat model's order:
  - the server sends Resolver calls through the Circle wallet, with a
    signing-latency check against the sweep;
  - the owner calls `setSigner` with the operator key, on the rehearsal
    path first (Stage 3 plan);
  - the keeper and the seeder get their own keys.
- The owner signs every on-chain role change. Nothing here deploys a
  contract or moves funds.

## D-188 — Keeper and seeder get their own keys: keeper a raw key, seeder a Circle wallet (owner, 2026-12-16)

**Context.** After D-187 the Resolver's signer is a Circle wallet. The
deployer key `0x4EF8…12C3` still held the MarketStateRegistry's operator
and keeper roles, and `MARKET_SIGNER_PRIVATE_KEY` was the only key the
server could use for the keeper and for market creation and seeding. The
threat model's steps 3 and 4 give each its own key. No markets existed on
chain yet, so nothing had to be migrated.

**Decision (owner, 2026-12-16).**

1. **Keeper** (`updateMarket` only, about every 10 minutes per open pool):
   a new raw key, `KEEPER_PRIVATE_KEY`, sensitive in Vercel with a copy in
   the owner's Keychain and a little USDC for gas. A leak can move only fee
   inputs, within the contract's caps. It stays off the shared Circle gas
   limits.
2. **Seeder** (create, register, open, seed, reband, reclaim; holds the
   operating USDC): a Circle developer-controlled wallet. It must also be
   the registry's operator, because `registerPool` is operator-only. The
   handover is two-step: the deployer proposes and the seeder accepts
   through Circle.

**Built.**

- `lib/sports/market-writer.ts` sends one contract call through the raw key
  or Circle. The seeder's writer (`seederWriter`) calls only the markets
  contracts.
- The keeper (`keeperWallet`) checks the registry's `keeper()` before each
  tick and writes nothing when its key is not the keeper.
- Scripts:
  - `markets:key-check` (read-only);
  - `markets:create-circle-seeder`;
  - `markets:accept-registry-operator`.

**Consequences.**

- The deployer key keeps only the Resolver's operator role (D-187),
  offline.
- `MARKET_SIGNER_PRIVATE_KEY` is no longer needed for any production path.
- The seeder shares the Circle Gas Station policy's daily limits with the
  agent wallets and the settlement signer.

**On chain (2026-12-16).**

- The registry's keeper is now `0xcC42…D6b0`.
- The registry's operator is now the seeder Circle wallet `0x77cb…81ba`.
- The keeper has 1 USDC for gas.
- The seeder is not funded yet, so its Vercel variables are held back until it is.

Transactions are listed in the threat model §7.

## D-189 — Seeder capital engine: every seeder spend is checked, reserved, limited and recorded; production stays off (owner, 2026-12-16)

**Context.** Market creation sent seeding transactions without checking the
seeder's balance. Nothing stopped two cron jobs from spending the same
USDC. A market could be listed before its pool was seeded. The seeder is
a Circle wallet (D-188); it was unfunded when this was decided.

**Decision (owner, 2026-12-16).** Build a capital engine in front of every
spend by the seeder, and keep production disabled until the owner
authorizes it after an independent security review. The engine verifies
the balance before each commitment and keeps a minimum reserve. It caps
active markets, daily deployment and total exposure. It serializes passes
and reserves capital in rows. It refuses buys on unfunded markets. It
funds games in priority order, reconciles after crashes and settlement,
records cost and P&L, alerts, can be paused, and fails closed.

**Built.** See section 8 of `docs/security/key-separation-threat-model.md`
for the controls and their threats.

- `server/src/lib/seeder-capital/` contains:
  - policy (pure);
  - engine;
  - store;
  - live wiring;
  - priority inputs;
  - alerts;
  - report.
- Migration 0083 adds three tables and `markets.funded_at`.
- `createMarketsOnChain`, `rebandOpenMarkets` and `reclaimSettledMarkets`
  run through the engine.
- The trade gate refuses buys while `funded_at` is null.
- The owner's command is `npm run seeder:capital`.

**Defaults** (environment variables; the owner may change them):

- reserve: 10 USDC;
- active markets: 10;
- daily deployment: 100 USDC;
- exposure: 200 USDC;
- low-balance alert: 25 USDC;
- Gas Station cooldown: 60 min;
- priority: NFL 3, others 1.

**Consequences.**

- `SEEDER_LIVE` is unset in production, so no market is created or
  funded.
- Research, agent analysis and paper trading run in every league
  regardless of funding.
- Markets created before this change have no `funded_at`, so their buys
  are refused until a pass confirms their pools. None exist on Arc today.
- Activation, still pending:
  1. the independent security review;
  2. the owner funds the seeder;
  3. the owner sets the seeder variables and `SEEDER_LIVE=1`.

## D-190 — Per-league audit findings A-1 to A-5 fixed; promotion rule v2 adopted before any paired game (owner, 2026-12-17)

**Context.** The read-only adversarial audit of 2026-12-16
(`docs/audits/2026-12-16-per-league-adversarial-audit.md`, branch
`audit/per-league-adversarial-2026-12-16`) found every schedule league
Inconclusive. It listed five findings, A-1 to A-5, and no remediation was
approved then. On 2026-12-17 the owner asked for A-1 to A-5 to be fixed,
under the standing limits:

- no frozen model file edited;
- no holdout reused;
- no promotion;
- no new paid service.

**What changed.**

- **A-1 (High), model disagreement.** Already done in #476 and #477: the
  Mantua score's gap is called "model disagreement", and the chat never
  ranks games by it. Nothing more here.
- **A-2 (High), underconfident season start.** A new shadow version,
  `elo-league-v2-…-hist3`, with the same settings as v1:
  - its ratings are seeded with three years of `team_game_stats` that were
    available before each forecast;
  - a league whose history keys match under 90% of its teams gets no v2
    number;
  - v1 keeps recording unchanged, so its record is not lost;
  - registered as EXP-033.
- **A-3 (Medium), thin line data.** `event_line_history` (migration 0084,
  append-only) stores every book's opening line, and each change of its
  latest line, from the feed already read. No new source or spend. The
  report gains a line coverage table: opening lines, books per game, and
  lead time from the last line read to the start.
- **A-4 (Medium), soccer extra time.** A soccer game ending in extra time
  or penalties has no stored 90-minute result. It is left out of every
  score and out of v2's inputs. v1's inputs are part of its fixed version
  and are unchanged. Settlement already holds such games for a person;
  that is not changed here.
- **A-5 (Medium), the rule.** Rule v2 (`schedule-shadow-rule-v2`) replaces
  v1 as the rule a league must pass (EXP-034 supersedes EXP-030). It was
  decided while no league had a paired game under it. A league passes
  when it has:
  - 300 paired games;
  - a model − line Brier better than the line, by a day-resampled
    one-sided p, Holm-adjusted across every league and version at 0.05;
  - a calibration slope interval that contains 1 and an intercept
    interval that contains 0 (also day-resampled).

  ECE is reported with no threshold, and rule v1's verdict is still
  printed beside v2's.

**Consequences.**

- Nothing is promoted or shown, and no league is closer to a verdict. The
  counts are unchanged and C-4 is unaffected.
- Migration 0084 is additive and applies on merge.
- v2 starts recording on the first schedule pass after deploy, under the
  existing `SCHEDULE_SHADOW_MODELS` switch.

**Left open.**

- The audit's A-6 to A-10.
- The settlement-side extra-time hardening (carry ESPN's status name), in
  the operational readiness report as G3.

---

## D-191 — Data and model ownership: founder decisions on the gap analysis (founder, 2026-12-19)

**Decision.** The founder decided all seven questions in section 5 of
`docs/strategy/data-model-ownership/gap-analysis.md`, and an eighth on two
optional purchases. The full text, the execution constraints and the work
each decision opens are recorded there (sections 5, 5.1 and 5.2). In short:

1. Only data with verified third-party processing rights may be sent to
   Anthropic. Unverified source content transmission is suspended.
   Sportradar's contract is to be reviewed.
2. Every existing use is registered, without registration granting
   permission. Unverified ESPN model training is suspended. Polymarket and
   Kalshi storage and simulation rights are to be verified. Settlement,
   evaluation, simulation and external AI inference become separately
   enforceable uses.
3. OD-1 (nflverse) is P0.
4. One temporary Neon branch is approved for a restore test. A costed,
   independent encrypted backup is proposed before anything is provisioned.
5. Delleon McGlone is the interim evaluation corpus reviewer. The 130
   quarantined examples stay quarantined until individually eligible.
6. Customer conversations stay out of training and evaluation. User data
   deletion is a public launch readiness requirement.
7. Retention windows are set per source after contractual verification.
8. The production Sportradar key and a kickoff-time source are deferred.

**Consequence.**

- Recorded only. The suspensions in 1 and 2 are not yet enforced in code:
  ESPN, Sportradar and nflverse content still reaches Claude prompts, and
  shadow models still record on ESPN-fed results, until E-1 and E-2 (gap
  analysis 5.2) are built and switched on.
- The kill switch (D-178), the promotion criteria, the exhausted holdouts
  and the frozen models are untouched, as the constraints require.
- No infrastructure was provisioned and nothing was purchased.

### D-191 addendum: independent backup storage (founder, 2026-12-19)

Recorded as given. Detail and status: `docs/runbooks/database-backup.md`.

1. Cloudflare R2 remains the selected independent backup provider.
2. Do not enable immutable bucket locks for any retention tier until
   contractual and privacy requirements have been verified.
3. Retain the proposed 7 day daily, 35 day weekly and 400 day monthly
   retention windows as provisional settings only.
4. Proceed with private bucket configuration, but do not upload
   production data until storage and retention rights are confirmed.
5. Accept the bucket scoped Object Read & Write credential limitation.
   Document the associated deletion risk and correct the inaccurate
   write-only references in the workflow and runbook.
6. Implement the same day rerun fix using unique, timestamped object
   names. Preserve lifecycle prefixes and prevent accidental overwrites.
7. Implement independent missed backup monitoring with a 26 hour alert
   threshold using existing monitoring infrastructure where possible.
8. Require a second offline copy of the age private key on a separate
   physical device.
9. Test R2 uploads, lifecycle behavior, lock behavior and restoration
   using synthetic data before authorizing a production backup.
10. Document how restored databases will honor previously completed
    customer deletion requests and applicable source retention
    restrictions.

Constraints: keep `DB_BACKUP=0`. Do not modify the existing Neon
snapshot schedule. Do not authorize production backup activation until
retention clearance, credential configuration, independent monitoring
and the isolated restore procedure are ready. Workflow corrections and
their tests go in a separate PR.

## D-192 — Production seeder activation: founder decisions (founder, 2026-12-19)

**Decision.** The founder decided the ten open items before funded markets on
Arc. The item-by-item state is in
`docs/ops/readiness/activation-checklist.md`.

1. The external third-party security review stays mandatory. Every finding
   is closed, or accepted by the founder in writing.
2. F-18 is resolved with separate Circle entities for the seeder and for the
   settlement signer, each with its own credentials. The shared-credential
   risk is not accepted (`docs/security/circle-credential-isolation.md` §8).
3. Preparation for the offline owner override key and the recovery key goes
   ahead. The founder creates, secures and signs with them. Private key
   material never enters the repository, application logs or AI
   conversations.
4. To be completed: the owner override rehearsal, the kill switch drill, the
   seeder pause drill, the watchdog heartbeat check and the verification
   that alerts reach a person.
5. Accepted: when a required second feed is unavailable, settlement waits
   for a person (review F-5).
6. Non-NFL leagues stay at seeder priority weight 0 until each has a
   verified second settlement source.
7. All outstanding technical checks are to be completed: on-chain roles,
   credential separation, applied migrations, old router balances, router v2
   positions, the Gas Station policy and the fork rehearsals on the exact
   activation commit.
8. Approved: the 20 / 8 / 80 / 80 seeder configuration and a 10 USDC market
   seed, subject to verification of each limit's meaning and enforcement.
9. Approved: an initial 100 USDC of seeder capital, only after every
   blocking requirement has passed.
10. The recurring GitHub Actions billing interruption is resolved before
    final activation.

**Constraints.** `SEEDER_LIVE` stays off. The seeder wallet is not funded. No
market is activated with real capital. No security finding or required CI
check is bypassed. No paid infrastructure without approval. The forecasting
promotion gate is unchanged. Production activation needs separate, explicit
founder authorization.

**Consequence.**

- Recorded, and the checks in item 7 were run on 2026-12-19. Verified: the
  on-chain roles; the three role addresses differ; all migrations applied;
  routers v1, v2 and v3 hold nothing and v1 and v2 never held a position;
  both fork rehearsals pass on main `5d8d044b` (21 of 21 and 24 of 24).
- Item 8's verification found that the limits do not mean what the proposal
  said (finding L-1 in `docs/ops/readiness/seeder-config-proposed.md`): the
  engine reserves 18 USDC per market and a 10 USDC seed spends about 12.2
  USDC, so 20 / 8 / 80 / 80 with 100 USDC funds 2 games (4 markets, about 49
  USDC), not 4. The limits are safer than described. They were not changed;
  whether to keep them is the founder's call under item 8's condition.
- The Gas Station policy has no contract list, so there was nothing to
  change for v3. Its console check (active, no Mantua address blocked) needs
  the founder's sign-in.
- Item 2 changes two addresses: the seeder (through `ReplacePrimary`, a
  72-hour pause, signed with the recovery key) and the Resolver signer
  (`setSigner`, signed with the deployer keystore). The role read-back and
  the rehearsals are repeated afterwards.
- Nothing was funded, switched on or purchased, and no forecast changed.

**Addendum, 2026-12-19 (founder).** Shown finding L-1, the founder kept the
20 / 8 / 80 / 80 limits and the 10 USDC seed: 2 games (4 markets, about 49
USDC) funded at a time. Item 8's condition is met. Nothing is set in
production.

---

## D-193 — Application testing is the current engineering priority; every other workstream is paused (founder, 2026-12-19)

**Decision.** From 2026-12-19, and until the founder lifts it, engineering
work supports the founder's own testing of the application: function,
usability, bug fixes, stability, security and data integrity, and regression
tests. The directive is recorded in full in
`docs/ops/testing/directive-2026-12-19.md`.

- No new feature, infrastructure, research experiment or architectural
  change without the founder's explicit approval. An outstanding task in an
  earlier plan is not a reason to start work.
- Workstreams: open source integration completed; historical forecasting
  research closed; data and model ownership paused; independent backup
  paused after the synthetic validation; on-chain infrastructure built, with
  activation deferred; the external security review prepared, with delivery
  deferred; production activation deferred. Deferred work is not cancelled,
  completed or waived, and every plan, open decision, acceptance criterion
  and activation checklist is kept.
- A reported bug is reproduced, traced to its cause, given a severity (P0 to
  P3, or Enhancement, which is deferred), fixed with the smallest change,
  covered by a regression test, verified and recorded. A fix that would
  touch a frozen security path needs the founder's approval first.
- The production controls stay as they are: `SEEDER_LIVE` off, the seeder
  wallet unfunded, `VITE_GASLESS_ENABLED` disabled, `DB_BACKUP` `0`,
  `DB_BACKUP_MONITOR` unset, `DATA_USE_ENFORCE` `1`, `INFERENCE_GATE` unset,
  `RESEARCH_AGENTS` `0`, the forecasting kill switch on, ESPN shadow training
  suspended, the research vault sealed, the 130 quarantined examples
  quarantined, no production data in R2. No production environment variable
  changes without authorization.
- The review baseline stays at `e215542a`. The archive is not shared without
  the founder's authorization. The v3 sell failure stays partially resolved,
  pending independent verification.
- The freeze exceptions for PR #559 and PR #564 are approved, limited to the
  changes already assessed
  (`docs/ops/readiness/security-review-freeze-violations.md`). They authorize
  nothing further.

**Consequence.**

- Recorded. The controls that can be read without a console were read on
  2026-12-19 and match; the table, with what was not re-read, is Part 1 of
  the directive record. Nothing was changed.
- Testing sessions are recorded in `docs/ops/testing/session-log.md`.
- One point is left with the founder: under D-181 the user-facing NFL
  analysis shows the `v_adjustments` probability and its gap to the market
  while `MANTUA_SCORE` is `1`, which sits beside the directive's "market
  consensus as the approved production forecasting baseline". It is a
  display; the production slot is untouched and no signal is approved. It
  was left as it is.
- No implementation work was started and no backlog was created.

**Addendum, 2026-12-19 (founder).** On the point about D-181 the founder
decided: "Turn it off". `MANTUA_SCORE` was removed from Vercel production and
from the Actions variables, and production was redeployed. Read back:
`/api/markets/scores` is `off`, and the analysis for the six NFL games on the
slate serves the market consensus with no model and no score, which also
confirms the kill switch is on. D-181's code is unchanged; switching the
score on again needs the founder's instruction.

---

## D-194 — The testing directive is lifted for phases 1 to 3 of age gating and US geofencing, and for nothing else (founder, 2026-12-23)

**Decision.** The founder supplied the age gating and US geofencing
specification (`docs/compliance/age-gating-geofencing-spec.md`), reviewed the
seven-phase plan, and on 2026-12-23 answered "yes, start phases 1 to 3" to
the question of whether to build them with D-193 lifted for that work.

- In scope: the age self-attestation (record, routes, onboarding dialog), the
  versioned jurisdiction policy with every jurisdiction UNREVIEWED, and the
  eligibility service with its audit record. Migration 0090.
- Not in scope, and still paused under D-193: the geolocation provider,
  enforcement on the trading, agent, scheduled and wallet paths, the
  live-trading screens, and contract-level enforcement.
- No frozen path is changed
  (`scripts/security/review-freeze.paths`). No production environment
  variable is changed. Live trading controls are untouched.
- D-193 otherwise stands as written.

**Consequence.**

- Built as described in `docs/compliance/age-gating-phases-1-3.md`, which
  also lists what the build does not do and the defaults it chose where the
  specification is silent.
- The eligibility service decides and records; nothing on a trading path
  calls it yet. No jurisdiction is approved, and with no location provider
  its answer for live trading is always a denial.
- The founder was told on 2026-12-23 that the real-money trade routes need
  only a sign-in and that the router on Arc is public, and chose to keep to
  the plan as written. No restriction was added to those routes.

---

## D-195 — The phase 4 location provider interface is built with a deny-all default; no provider is chosen (founder, 2026-12-23)

**Decision.** After verifying phases 1 to 3 on production (signed in, the
dialog worked), the founder asked on 2026-12-23 to "build the phase 4
provider interface with the deny-all default".

- In scope: the interface a geolocation compliance provider implements, the
  default that verifies nobody, the rules that turn a provider's report into
  evidence, and the wiring into the eligibility service.
- Not in scope: choosing, buying or integrating a provider; the client side
  that collects location; stored location attestations; enforcement on any
  trading path (phase 5). D-193 otherwise stands.
- No frozen path, no migration, no environment variable.

**Consequence.**

- `server/src/lib/eligibility/location.ts`. The provider in force is
  `denyAllProvider`, so the service still denies live trading for everyone.
- The freshness, lifetime, accuracy and timeout values are placeholders for
  counsel and the chosen provider to set.
- Replacing the default is a release decision under section 11 of the
  specification, not a configuration change.

## D-196 — Resume quantitative research on fresh, rights-cleared data (founder, 2026-12-23)

The founder authorized resuming quantitative research, superseding the pause in D-193 for this work. Continue QUANT-02 through QUANT-04 using only fresh, rights-cleared data. Keep live trading and model promotion disabled.

D-191 source restrictions, consumed holdout protections and independent review still apply. This decision grants no provider rights, registers no experiment and changes no production setting. The D-193 score shutdown remains in force.

## D-197 — Finish the remaining capability plan tasks in code and simulation (founder, 2026-12-23)

After being told that the market intelligence, portfolio, execution and agent workstreams are new feature work that D-193 still paused, the founder instructed: "Finish all remaining tasks, please." This lifts the D-193 pause for implementing the remaining tasks in `mantua-capability-gap-closure-plan.md`.

Reading applied to this instruction (the implementer's interpretation, not the founder's words): it covers code, tests, simulation and documentation on the audit branch. It does not grant provider or venue rights, legal clearance, security sign-off, external data transfers, production configuration or deployment, capital movement, live trading, model promotion or live autonomy, each of which the plan's section 12 lists as a separate explicit approval. Frozen security paths stay untouched. Tasks that depend on those approvals stay blocked.

## D-198 — A reported revert never returns daily cap headroom; supersedes C-024 (founder, 2026-12-23)

The founder authorized "removing the reverted trade spending release as a separate P-1 security pull request" and required C-024 to be formally superseded.

**What changes.** C-024 (closed 2026-09-22) let `/api/markets/fills` give back the daily cap reservation of a user-signed buy when the user reported that it had reverted. That release is removed. A reported revert is still answered with 422 `TX_FAILED`; it no longer touches the spending ledger or writes an activity entry, and the response no longer carries `intentReleased`.

**The rule from now on.** For user-signed market and combo trades, a reservation is made when the server issues calldata and stands until the daily period resets at 00:00 UTC. That holds for a trade that succeeds, one that reverts, and one that is never signed. The only exception is a failure while the server is still building the calldata, when nothing was handed out.

**Why.** The release acted on a user's own report. C-024 verified the amount, the sender, the router and the revert, and counted each transaction once, but not that the server had issued the calldata, so self-built reverts minted headroom (finding P-1). Verifying issuance would not be enough: calldata stays valid for 10 minutes, so a user can make a genuine trade revert, collect the release, then submit the same calldata again. The app never used the release.

**Accepted cost.** A user whose trade genuinely reverts has that much less headroom until 00:00 UTC. In the app this was already the case.

**Not covered.** The cap governs what the server issues, not what a user signs on-chain with their own wallet. SC-4 stayed open for Circle transactions at this decision; it was fixed afterwards (`docs/security/refund-original-day-2026-12-23.md`). Evidence and the review of other release paths: `docs/security/revert-release-removal-2026-12-23.md`.

## D-199 — Capability plan: decisions 1, 5, 8, 9 and 15 approved (founder, 2026-12-23)

The founder approved the recommended answers to five decisions of the capability activation plan (PR #579, section 13), and authorized building the remaining Phase A pull requests.

1. **Freeze exception for `server/src/env.ts`** (plan decision 1), limited to four optional settings: `MARKET_INTEL`, `PORTFOLIO_INTEL`, `EXEC_SIM_ROUTING`, `AGENT_INFRA`. Off unless set. It authorizes no other change to a frozen path.
2. **Operator write-off** of a stuck simulated order (plan decision 5), with the requirements in section 6 of the plan.
3. **USD and USDC contracts are equivalent for comparison**, with a visible note (plan decision 8).
4. **A migration for the simulated order log** (plan decision 9). The plan calls it 0092; the number is confirmed when the pull request opens.
5. **A migration for model usage records, kept indefinitely** (plan decision 15). The records hold no message content.

Not granted: any merge, any production setting or activation, any data right (Kalshi and the other sources stay with the founder and counsel), live execution, seeding, or phase 5 enforcement. Each merge needs its own approval.

**Consequence.** The settings are read through `server/src/lib/capabilities.ts`. Simulated routing and the assistant's new loop have no user value. Comparison and portfolio have separate operator and user values, so opening them to users is a second deliberate step.

## D-200 — Quantitative research is paused again during application testing (founder, 2026-12-24)

Asked whether new research under D-196 should pause during testing, the founder answered: "Pause research". D-196 is suspended, not withdrawn: QUANT-02 to QUANT-04 stop where they are and nothing is registered, collected or run for them until the founder resumes it. D-193 applies to research again.

Not affected: capability work already authorized and in progress (#603, #604, B3), the scheduled production jobs that were already running, and the rights, holdout and promotion rules. No setting was changed.

## D-201 — Product-first onboarding: build all three parts, hold the launch (founder, 2026-12-25; hold lifted 2026-12-29)

The founder specified removing the landing page, letting visitors ask the home chat three questions before signing in, and putting the age attestation before the login. Shown the scope and its blockers, the founder chose: "Build all three PRs; leave the landing page removal unmerged until legal confirms". This is an exception to D-193 for this work only.

1. **Question limit on the server.** Three answered questions per browser, renewing after 30 days, counted in `guest_questions` (migration 0094). It replaces the limit of three a day per IP address, which counted failed requests and, with no shared store configured in production, counted separately in each server instance. Ceilings bound what clearing a cookie can gain: 12 questions per network and 300 in all per 24 hours, which also count questions that cost a model call without an answer. If the count cannot be read, the visitor is asked to sign in.
2. **Sign-in flow, messages and conversation.** Sign-in prompt, age attestation, then the existing login; the conversation belongs to the account that continues it. The attestation made before signing in is held in the browser tab for an hour and recorded by the existing endpoint once there is an account. It is dropped when the visitor closes the login or an account signs out, and is not used if the Terms, privacy or attestation version has changed. "I already have an account" skips it; an account without a valid attestation is still asked after signing in. The conversation stays in the browser tab, tied to the account id, and is not stored on the server.
3. **Landing page removal.** It removes the private beta access code, so it opens the site to the public. It was to stay unmerged until legal confirmed that anonymous research before an age attestation is permitted. It was merged on 2026-12-29 after the founder answered: "confirmed, and merge." User data deletion, which D-191 makes a public launch requirement, was not built at that time.

   **Correction (2026-12-29).** That answer, and the implementation guidance in this decision, are product decisions. Neither is legal approval, and this entry first read as if it were. Asked directly whether a qualified lawyer had approved anonymous research before the age step, the founder answered the same day: "Yes: counsel approved." That is the founder's report. The approver's name, the date, the scope and any written advice were not given and are not on file here. Add them when they are available.

**Not granted:** any change to trading, risk or forecasting, phase 5 enforcement of eligibility on trade routes, or any data right. No source is cleared to be sent to Anthropic, and guest questions send the same data the chats already do.

**Frozen paths.** None changed. The old limiter stays unused in `server/src/middleware/rate-limit.ts` until the external review freeze ends.

## D-202 — User data deletion: what goes, what stays (founder's instruction, 2026-12-29)

**Decision.** The founder instructed: scope and implement the D-191 deletion requirement, with authenticated requests, associated account and conversation data, retention exceptions and tests, preserving legally required records, and have it reviewed before merging. Design: `docs/strategy/data-model-ownership/user-data-deletion-design.md`. The table by table list is `server/src/lib/account-deletion/coverage.ts`, and a test fails when a table is missing from it.

**Defaults chosen in the build, for the founder and counsel to confirm:**

1. Trade, transaction and position records are kept under the wallet address, without the login or email address. So are the daily spending totals, forecasts and an institution's custody records.
2. The wait is 14 days, and the person can cancel during it.
3. The text of support tickets is removed. The ticket itself stays, without the person.
4. IP address, browser type and free text are removed from the audit log on deletion. There is still no fixed period for everyone else.
5. The age confirmation and Terms acceptances are deleted with the account.
6. Deletion does not start while the login's own wallet or the agent's wallet holds more than 10 cents, an open position or money in an unfinished agent job, or cannot be read. Deleting the login ends access to both. The wallets are read on Arc only: an agent wallet on another network stops the deletion, and the person is told to withdraw from every network they used.
7. An account under an eligibility review cannot delete itself, because that would lift the block. It has to ask by email. So does someone whose agent wallet an institution controls.

**Not decided:** which laws Mantua designs to, and so the response deadlines and any minimum period for keeping records. No legal review of this deletion policy is on file.

**No notice to existing users (founder, 2026-12-29).** The Privacy Policy that took effect with this change promises additional notice of material changes. The founder judged this change not material, so existing users were not notified and no notice was built. This is the founder's judgment, not legal advice; whether the change is material stays on the counsel checklist in `docs/legal/PRIVACY-POLICY-DRAFT.md`.

## D-203 — Agent infrastructure goes live, with restricted data shown but not sent (founder, 2026-12-29)

**Decision.** The founder directed that `AGENT_INFRA` be completed and enabled in production, for customers and not only the operator, using all information that may be used, without bypassing any data right. No restricted source is cleared by this entry.

**How the rights rule is applied.** Per result, not per tool:

1. A result that holds uncleared source data is shown to the reader by Mantua itself. The model gets a fixed notice and, for some tools, fields that are Mantua's own (the risk policy, a sizing refusal under the no-trades policy, the number of approved model signals, the state of a request the user made). Each field is checked against a strict list twice, once where it is made and once at the gate (`inference-gate/model-view.ts`).
2. The notice never says whether the source held anything, or why a read failed.
3. A game or contract is named to the model by a stand-in (`game-1`), the same whether or not one was found, and a new one for each question, so that two of them never show who plays whom.
4. The National Weather Service forecast is sent to the model: its data is in the public domain, on the licence text recorded in `rights-registry.ts`. It is the only third-party source cleared.
5. Of an action on a game or contract the model is told only that it was asked for. The user reads how it ended. The questions the page offers under a result name only a team the reader named.

**The evaluation.** The 119-question live comparison of plan section 14 is replaced by a controlled one with made-up data (`scripts/agent-infra-eval.ts`, workflow `assistant-eval`), so that no restricted data is sent to measure it.

**Switches.** `AGENT_INFRA=operator` for the operator's assistant; `AGENT_INFRA_CHAT=1` for the home chat. Either one unset gives the earlier loop back. That earlier home chat sends restricted data to the model (D-191, interim state), so turning `AGENT_INFRA_CHAT` off is a rollback for a fault, not a resting state.

**Not changed:** the Sports Agent and support chat, `INFERENCE_GATE` (unset), trading, risk and forecasting. The Sports Agent still sends restricted data under the interim decision of 2026-12-19.

**Known remainder.** The list of the operator's decisions is their own record and is given to the model in a later request, without the game. A decision made in between shows in it. So when the operator asked for one on two named teams, a new entry tells the model that they meet, and a preview listed in it that the contract had data. It gives no time, price, score or figure.

On a league's page, the button on a game row, and the offer for the game in view, send that game's two team names as the reader's question. The game in view can be one the page opened on by itself. The home page's featured game, which Mantua picks, sends one team.

**Also changes with the switches off:** the questions the home chat offers under a chart name one team, and only one the reader named.

**Open, for the founder and counsel:** written permission to send each of The Odds API, ESPN, Sportradar, nflverse, Polymarket and Kalshi data to a model provider. Until then the model cannot talk about those figures; the cards carry them. _(Replaced by D-204.)_

## D-204 — Data sources authorized by the founder; the Sports Agent moves to the shared loop (founder, 2026-12-29)

**Decision.** The founder authorized every available source for ingestion, storage, display, AI inference and analysis, research, market and portfolio intelligence, agents and customer-facing analysis, superseding the suspensions of D-191 and D-203 that waited only on that authorization. The same directive keeps "explicit provider restrictions", security controls, provenance and API limits. A source is therefore closed to the model only where its provider's own terms say so. Terms were read on 2026-12-29.

| Source                   | To an AI model | Basis                                                                                                                                                                       |
| ------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Odds API             | Yes            | Its terms allow storage, commercial display, derived values and analytical, user-facing apps; no resale of the raw feed                                                     |
| nflverse                 | Yes, credited  | CC BY 4.0. Snap counts (Pro Football Reference) are not sent                                                                                                                |
| Polymarket               | Yes            | No term on AI. Section 4.2 closes the data to capital market clients and data distributors without an agreement; the founder's reading is that Mantua is neither            |
| National Weather Service | Yes            | Public domain                                                                                                                                                               |
| Mantua's own data        | Yes            | Own                                                                                                                                                                         |
| ESPN                     | No             | Disney Terms of Use, licence grant: no use of its products with an AI tool, prompting included                                                                              |
| Kalshi                   | No             | Data Terms, section II: use with AI to generate output is prohibited. Developer Agreement, sections 3 and 3.1: API data is for the member's own trading                     |
| Sportradar               | No             | Master Terms, section 2.1: display only, on the properties of an order form; not for a prediction market without prior written consent. No order form or consent is on file |
| X, Reddit                | No             | Terms not verified; the integration is off                                                                                                                                  |

A written permission from ESPN, Kalshi or Sportradar changes its row; nothing else is needed.

**How restored data reaches the model.** Through reads whose sources are all cleared, so the gate passes the result whole and is not loosened: `nfl_research`, `nfl_week` and `nfl_table` (`lib/cleared/nfl-read.ts`), offered in all three assistants. The sources of the operator's tools were traced to their tables and corrected in `inference-gate/provenance.ts`: 17 that had been marked with every source hold only cleared ones. Results that hold ESPN, Sportradar or Kalshi data are still shown to the reader in full, as cards.

**Holds only while no model signal is approved and sizing is `no_trades`:** the clearance of `assess_contract`, `slate_opportunities`, `size_position` and `attribution`, because an approved signal would bring in models built on other sources. A test fails when either changes.

**What has no cleared source:** live scores, injuries, player statistics, and every league but the NFL. The model says where those are on the page and does not quote them.

**The Sports Agent.** With `AGENT_INFRA_AGENT=1` it runs on the shared loop (`lib/sports-agent`) with the same tools, limits, confirmations, audit rows and stored sessions. The model names a team; the server finds the game, so no source's id is sent. A confirmed action is run with the arguments the user was shown, not with what the model writes. An earlier answer goes back to the model only when everything it was written from is cleared. Unsetting the switch gives the earlier loop back, which sends restricted data: a rollback for a fault, not a resting state.

**Not changed:** live trading permissions, forecasting gates, risk controls, `INFERENCE_GATE` (unset, for the earlier loops only), support chat, and model training on ESPN data (its terms exclude it). `RESEARCH_AGENTS` stays off: its agents read ESPN and Sportradar.

**For the founder and counsel.** The standard Kalshi and Sportradar terms also bear on showing and storing their data in Mantua, which was so before this entry. That is not changed here.

## D-205 — ESPN, Kalshi and Sportradar free API data goes to the model, on the founder's decision (founder, 2026-12-30)

**Decision.** The founder directed that whatever free API data is available from ESPN, Kalshi and Sportradar be used everywhere, the AI model included, and that data which is not free or not available to Mantua is not used. The founder's stated grounds: ESPN's API is free and public; the founder holds Kalshi's written approval to use its free API data; the founder has an account with Sportradar. This changes the three "No" rows of D-204's table.

**What is recorded, and what is not.** No permission document from any of the three is on file in the repository. Each provider's published terms, as read on 2026-12-29, say otherwise (D-204's table has the clauses). The rights registry therefore keeps each entry as `prohibited` with its clause, and adds an `override` naming this decision. The reading of the terms and the risk are the founder's. Filing the documents would let each entry be changed to `authorized` on its own evidence.

**How it works.** One switch, `FOUNDER_SOURCE_OVERRIDES=1` (read in `rights-registry.ts`). On: the three sources count as authorized for `external_inference` to Anthropic, so every tool result they are in reaches the model whole, in the home chat, the Sports Agent and the operator assistant. Unset and redeployed: the providers' terms as read apply again. That is the rollback if a provider objects; no code change is needed, and answers stored while the switch was on are kept from the model afterwards.

**Not changed.** Model training on ESPN data (suspended, D-191), settlement, the evaluation corpus, the Kalshi research archive, the Sportradar trial products (hard-coded `prohibited`), X and Reddit, live trading permissions, forecasting gates and risk controls. The controlled evaluation still runs with the switch off: it tests that withholding works, which the rollback depends on.
