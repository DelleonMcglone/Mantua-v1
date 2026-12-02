# Stage 3 plan — users keep control of capital, permissions and risk (live execution)

Brief drafted 2026-11-23 and signed off by the owner on 2026-11-24. Branch
`stage-3-brief`, from `main` after Task 033 (PR #285). Documents only:
nothing is built, no switch is set, no venue is contacted.

**The owner's goal:** "Stage 3 gate: users keep control of capital,
permissions & risk."

**Status: signed off by the owner on 2026-11-24** ("sign off the Stage
3 plan"). The owner accepted every recommendation in D-169 to D-176
(`docs/decisions/v2-open-decisions.md`) and the suggested live caps in
D-173: $25 per order, $100 per day and $250 total at risk, with the
capital floor set when the pilot account is funded. **Signed now, tasks
wait:** no Stage 3 task starts until:

1. the Stage 2 gate (Task 029) is signed off;
2. its readiness list, `docs/stage-3-readiness.md`, is merged into this
   plan (see [Stage 2 readiness inputs](#stage-2-readiness-inputs-pending-task-029)).

Still open, and the owner's: G-017 closed and markets opened, and the
Task 076 hook sign-off (D-169's prerequisites); and, at the gate's
start, the pilot's dates and minimum sample, and whether an external
security review of the execution path is required (D-176).

The agent prepares; the owner decides. Every switch named here is the
owner's, off by default, and no agent sets one.

## Where Stage 3 starts from

- **Stage 1 (D-163).** Conditional pass, signed 2026-11-21. No model
  signal is approved (`docs/benchmarks/gate-011-2026-11-21/eligibility.json`),
  so every Stage 3 EV, call and size uses the market consensus only.
  Conditions C-1 to C-3 were accepted on 2026-11-24, so the 2026-12-01
  lapse no longer applies. C-4 (the prospective targets) stays open.
- **Stage 2 (Tasks 012–033).** Merged. Its gate (Task 029) is in
  progress, with a live paper week from Thursday 2026-11-26 to Monday
  2026-11-30. "Execute" in Stage 2 means a **paper** order from a
  confirmed preview.
- **Venues.**
  - **Polymarket (international).** Read-only under D-139 and D-164. Its
    Terms do not permit trading from the United States; D-139 condition 4
    is "no wallet, no orders". The live-account integration is held
    (D-167).
  - **Kalshi.** Closed until written authorization (D-164).
  - **Polymarket US.** Closed until its Market Data Agreement is accepted
    (D-164). Trading there is a separate question again: it is a
    regulated exchange with its own account and trading terms.
  - **Mantua's own markets on Arc.** The Dynamic Market stack is deployed
    on Arc Mainnet (chain 5042), with Privy for users' wallets and Circle
    developer-controlled wallets for agents. **Markets are held closed**:
    `MARKET_SIGNER_PRIVATE_KEY` is unset in production until G-017 (the
    staging kill-switch drill, two weeks of dogfood, 10+ funded
    transactions) is done (`docs/tasks/launch-gate.md`). The audit gate
    was signed off **without an external audit** (G-018, 2026-10-01).
  - **Legal posture.** Eligibility is by user attestation, with no
    geofence (D-122). Counsel (D-012) is deferred by the owner.
- **What Stage 2 built that Stage 3 reuses:**
  - one risk policy, `docs/risk/policy.json` (Task 026). Loosening a
    limit needs the owner's confirmation and a 24 h delay. Task 026 says
    "the Stage 3 execution layer will enforce limits again,
    independently". Since D-177 (policy version 3), the two Kelly caps
    (`totalKellyBudget`, `maxKellyStake`) are policy limits too, under the
    same loosening rule;
  - the preview-id rule (Task 028): every order needs a confirmed, valid
    preview whose account, contract, side, type, size and limit it
    repeats exactly. The docs say Stage 3's live orders use the same rule;
  - pre-trade checks (027), the ledger and `PortfolioState` (022), P&L and
    the tie-out (023), exposure (024), attribution (025), drawdown
    responses and reports (026), the decision timeline (033);
  - the owner-only switches pattern (repo variables such as
    `PAPER_TRADING`, off by default);
  - the existing kill switches: `MANTUA_KILL_SWITCH` (deploy-time) and
    the Upstash runtime key `mantua:kill-switch`, which stop every write
    endpoint, including agent sends; and `STRATEGIES_KILL_SWITCH`, which
    disarms hedging strategies (`docs/ops/incident-runbook.md` §1).

## Scope

### What "execute" means in Stage 3

| Stage 2: paper order                                 | Stage 3: live order                                                                                        |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Filled by the simulator against stored books (027)   | Sent to the venue chosen in D-169; changes a real balance if it fills                                      |
| Ledger events with source `paper`                    | Ledger events with source `venue` (or `chain`), built from the venue's receipt, never from Mantua's intent |
| Paper accounts, starting capital chosen by the owner | Live accounts holding real USDC (D-170, D-171)                                                             |
| Orders are the owner's; no agent places one          | The account holder confirms each order; the agent's role is set by D-172                                   |
| Limit orders may rest (GTC); market orders are IOC   | Depends on the venue: on Mantua's AMM pools an order is one swap with a price limit and a deadline         |
| `PAPER_TRADING` switch                               | A new owner switch, `LIVE_EXECUTION`, off by default, plus per-account enablement                          |
| Paper and live never mixed                           | Still never mixed, in every total, report and screen                                                       |

A **live order** is any instruction that, if it fills, moves real
value. A **change** is a new preview and a new order: nothing that has
been broadcast is edited. A **cancel** stops an order before it is
broadcast, or, where the venue or wallet allows it, replaces a pending
transaction (Circle's cancel and accelerate). On an AMM venue, an order
that has been mined cannot be cancelled; it can only be closed by a new
order.

### Capital

- **The user's own funds.** USDC held in the user's own wallet (Privy
  embedded wallet on Arc). The user signs; Mantua never holds the key
  unless D-171 chooses otherwise.
- **The agent's spending.** USDC the user has moved to an agent wallet
  (Circle developer-controlled, so Mantua holds the key). It is spent only
  within the user's mandate and caps (D-172, D-173), and can be returned
  to the user's address at any time.
- **Mantua's own capital** (market seeding, liquidity, gas sponsorship)
  is **out of scope**: it is the operator's, governed by the launch gate
  and the existing seeding settings, and never counted in a user's
  balance.

### Permissions

- **Who may place an order:** the account holder, by confirming a
  preview. The agent may prepare previews; whether it may submit a
  confirmed order is D-172.
- **Who may change or cancel:** the account holder, for their own
  orders; the operator only through a kill switch, which stops new orders
  and never takes funds.
- **Agent delegation:** a mandate the user grants (markets, sides, maximum
  per order, per day and in total, expiry), recorded insert-only.
- **Spending caps:** absolute dollar caps per order, per day and in total
  at risk, on top of the risk policy's percentages (D-173).
- **Revocation:** the user can revoke any mandate or delegation at any
  time, and it takes effect before the next order. Nothing waits on the
  operator.

### Risk controls

- **Pre-trade limits:** the risk policy, re-checked at execution
  independently of the preview (Task 026's promise), plus the live caps.
  A user may tighten, never loosen, Mantua's limits for their account.
- **Kill switches:** global (the owner), per account (the user) and per
  mandate, plus automatic halts on named triggers (D-174).
- **Drawdown responses:** Task 026's responses apply to live accounts on
  live equity, separately from paper.
- **Settlement and withdrawal:** settled positions are redeemed through
  the resolution path (D-104); withdrawal to the user's own address is
  never blocked by a Stage 3 control (D-174).

### Out of scope

- Any external venue's order, cancel or transfer endpoint while D-164 and
  D-167 stand.
- Any model signal (D-163): sizing and EV use the consensus only.
- Fiat (D-123).
- Opening live trading to users beyond D-170's choice, or raising the
  pilot caps; each is its own owner decision after the gate.
- Mantua's own capital and market making.

### Invariants for every Stage 3 task

1. No live order without a confirmed, valid preview made for the same
   account, contract, side, type, size and limit (the Task 028 rule).
2. No live order outside the account's limits, caps and mandate, checked
   at execution.
3. Every live order, fill, fee, settlement, grant, revocation and
   kill-switch event is recorded insert-only.
4. The ledger is the source of truth and reconciles to the chain (or
   venue) with no unexplained difference.
5. Paper and live are never added together.
6. A kill switch stops new orders only. It never forces a trade and never
   blocks a withdrawal or a redemption.
7. Every switch is the owner's; the agent sets none.
8. No number is computed twice: Stage 3 calls the Stage 2 modules.

## Older consumer surfaces that predate Stage 2

Mantua's consumer app already moves money on Arc in some paths, outside
the Stage 2 modules. Each one needs the owner's call (D-175): **in scope**
(routed through Stage 3's controls), **reused** (its parts kept, its path
replaced) or **retired**. The agent counts none of them in or out.

**What they have in common.** Read from the repository on 2026-11-23; no
production state was queried for this plan.

- **No Stage 2 controls.** None of them imports the risk policy
  (`lib/risk`), the preview (`lib/preview`) or the ledger (`lib/ledger`),
  and the Stage 2 ledger reads none of their tables (`market_fills`,
  `circle_executions`, `paper_fills`, `portfolio_transactions`,
  `hedge_strategies`, `daily_wallet_spend`).
- **Two kinds of wallet, two kinds of control.** The architecture's own
  audit (`docs/architecture.md`, "Safety rails"): agent wallets are
  server-signed, so server checks are real rails; user wallets are
  self-custodied, so server checks on that path are advisory, not
  controls. The user-wallet cap is checked only on `/api/quote`, and the
  calldata routes skip it. Stage 3 inherits this fact: on the user's own
  wallet, Mantua's limits bind Mantua's own path, and the user can always
  act on-chain directly. That is the user keeping control, not a gap to
  close.
- **Shared rails today.** The per-wallet daily cap (`checkSpendingCap`,
  `daily_wallet_spend`; $500 user, $100 agent, $50,000 ceiling); the
  tier system of D-009 is unimplemented (`getWalletAge` has no callers);
  `MAX_SLIPPAGE_BPS` 500; `mantua_audit_log`.
- **The kill switch does not reach every money loop.**
  `MANTUA_KILL_SWITCH` and the runtime key block write methods and one
  GET cron (`/api/cron/strategies`). The GET crons `/api/cron/combos`
  (agent-wallet combo tickets), `/api/cron/resolution` and
  `/api/cron/live-sync` (both sign with the market signer) and
  `/api/cron/paper-loop` keep running. The architecture already rates it
  "REFACTOR".

| #   | Surface                                               | Defined in                                                                                                 | Main code                                                                                                                                                                              | Moves real value?                                                                                                                         | Own limits and switches                                                                                                                                                                                                         | State                                                                                                                          |
| --- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| S-1 | User trading on Mantua's Arc markets (consumer layer) | B1, B2, B4, B7; Task 050; 028 market redemption; 029 deposit and withdraw; 022 Privy custody; D-103; D-104 | `lib/sports/market-trade-build.ts`, `routes/market-trade.ts` (quote, calldata), `routes/market-fills.ts`, `routes/market-redeem.ts`, client `use-market-trade.ts`, `WithdrawModal.tsx` | Yes: the user signs real swaps from their own Privy wallet. Mantua's market signer seeds liquidity, creates, freezes and resolves markets | `guardSpend` on quote only; slippage limit; `MARKET_SIGNER_PRIVATE_KEY` unset keeps markets closed                                                                                                                              | Held closed: `factory.marketCount()` = 0 on Arc (2026-11-06); gasless path off (`VITE_GASLESS_ENABLED`)                        |
| S-2 | Circle agent wallets and spending policy              | B8; Tasks 018, 025, circle-custody-wave; D-008, D-009, D-109, D-110, D-114                                 | `lib/agent-wallet.ts`, `lib/agent-send.ts`, `lib/circle/*`, `lib/agent/policy.ts`; `/api/agent/wallet`, `/wallet/cap`, `/send`, `/policy`                                              | Yes: USDC on Arc from the agent wallet the user funded. No code path into the user's Privy wallet                                         | Daily cap; `agent_policies` (default $25 per trade, $100 per market, no auto-trading; the agent cannot write it); `AGENT_MODE` (`disabled`, `simulation`, `user_testing` default, `autonomous`); 503 without Circle credentials | Live on Arc since 2026-09-30 (wallet set and Gas Station policy); production `AGENT_MODE` not confirmed (P0 audit P0.1-6)      |
| S-3 | Agent execution gate and trade recovery               | Tasks 055, 078; D-114                                                                                      | `lib/agent/execution-gate.ts`, `confirmation-store.ts`, `trade-simulation.ts`, `lib/circle/finalize-agent-trade.ts`                                                                    | Gates the agent's money tools (execute, sell, combo, arm exit, basket, send, ERC-8183 jobs)                                               | Preview, regex-checked confirmation, single-use confirmation id, fresh simulation refusing a move over 100 bps; pending row before the receipt wait, so a retry cannot fill twice                                               | Built; its own preview, not Task 028's                                                                                         |
| S-4 | Automated hedging (B9)                                | B9, Tasks 035, 042; agent tool `mantua_arm_exit`                                                           | `lib/sports/strategy-*.ts`, `routes/strategies.ts`, `routes/cron-strategies.ts` (daily)                                                                                                | Yes: on-chain closes from the agent wallet. Positions in the user's own wallet are only triggered, and wait for the user's click          | Strategy `capUsd`, daily cap, `agent_policies` hedge block, 3 attempts; `STRATEGIES_KILL_SWITCH`, per-strategy disarm, auto-disarm on freeze                                                                                    | Built; acts only once markets open                                                                                             |
| S-5 | In-play trading (D-103)                               | D-103, Tasks 045, 047                                                                                      | `Market.sol`, the hook, `RiskPolicy`; `lib/sports/resolution.ts` (freeze sweep), `registry-keeper.ts`                                                                                  | Market semantics, not a path: trading stays open through the game and closes at FINAL, with a 12 h permissionless backstop                | No separate flag; server quoting halts if the data feed fails                                                                                                                                                                   | Applies once markets open. Stage 2 compares pregame with pregame only (D-149), so Stage 3's EV and calls have no in-play basis |
| S-6 | Consumer paper loop (Tasks 109, 114)                  | D-145, D-150                                                                                               | `lib/paper/*`, `routes/paper.ts`, `routes/cron-paper-loop.ts`, `.github/workflows/paper-loop.yml` (hourly)                                                                             | No: paper only, in `paper_portfolios`, `paper_positions`, `paper_fills` (migration 0037), apart from Stage 2's `paper_sim_*`              | Double opt-in (`paper.autoLoop`, default off), stake and daily budget, 5 trades a run                                                                                                                                           | Running hourly for opted-in users; Task 029 amendment A-1 reports it to the owner                                              |
| S-7 | Combos (D-119)                                        | Task 072                                                                                                   | `lib/combos/*`, `routes/combos-trade.ts`, `/api/cron/combos`                                                                                                                           | Yes, once markets open: user swaps, and agent-wallet combo tickets from the cron                                                          | Seeding settings (`COMBO_SEED_USDC`, `COMBO_MAX_OPEN_MARKETS`); correlated legs refused                                                                                                                                         | Built; markets closed. Its cron is not stopped by the kill switch                                                              |
| S-8 | Institutional custody (D-120)                         | Task 074                                                                                                   | `lib/custody/*`, `routes/institution-*.ts`, `ops-institutions*.ts`                                                                                                                     | Yes: segregated Circle wallet sets; withdrawals only to verified destinations                                                             | Dual control above a threshold; institution per-trade and daily caps; 503 without `MANTUA_OPS_KEY`                                                                                                                              | Built; production use not documented                                                                                           |
| S-9 | x402 buying and selling (D-106, D-114)                | `docs/x402-setup.md`                                                                                       | `call_paid_service` tool (buyer EOA `X402_BUYER_PRIVATE_KEY`); `routes/x402-*.ts`                                                                                                      | Buying: yes, small amounts from Mantua's buyer key. Selling: paid routes issue calldata only; the caller signs                            | $0.10 a call, $1 a day; `X402_ENABLED` default off; exempt from the execution gate by D-114                                                                                                                                     | Seller routes on since 2026-10-01 (owner, ahead of counsel); buyer state not confirmed                                         |

**Facts the decision should weigh** (not recommendations):

- S-1 is already a live order path for the user's own wallet, waiting
  only on markets opening. If markets open before Stage 3's path exists,
  live orders on Mantua markets would bypass the Task 028 preview rule.
- S-3 is a second preview-and-confirm design beside Task 028's. Two
  previews for one order would break "no number computed twice".
- S-4 and S-7 can act without a per-order confirmation (armed strategies
  and cron-managed tickets).
- S-6 writes paper rows Stage 2's gate does not count (029 amendment A-1).
- S-8 and S-9 move value outside NFL trading; S-9's buying spends
  Mantua's capital, not a user's.
- Small inconsistencies found on the way, for a follow-up: the
  architecture's Circle section still says blockchain `"BASE"` in one line;
  `MONEY_TOOLS` still lists `mantua_post_to_x`, removed by D-151;
  `docs/venues/mantua-onchain.md` calls G-018 🟡 where the launch-gate
  ledger marks it ✅; and the Task 076 security sign-off for the current
  hook address (`0x5E9a…28c0`) is still open (P0 audit P0.1-5).

## Stage 2 readiness inputs (pending Task 029)

Task 029 will write `docs/stage-3-readiness.md` after its live week
(2026-11-26 to 11-30). It is merged here as a table of items, each
assigned to a task below or to a new one, before any Stage 3 task starts.
The table stays empty until then.

| #   | Readiness item (from `docs/stage-3-readiness.md`) | Source (029 audit, workflow step or review finding) | Assigned to | Blocks |
| --- | ------------------------------------------------- | --------------------------------------------------- | ----------- | ------ |
| —   | _pending Task 029_                                |                                                     |             |        |

Where the readiness list is expected to add items:

- **Preview rule (029 check 8).** Any order without a valid confirmed
  preview, and any preview friction, goes to Task 119.
- **Money (029 check 6).** Tie-out or reconciliation gaps go to Tasks 116
  and 121. Check 6 will report live reconciliation as "none connected".
- **Legacy surfaces (029 amendment A-1).** Findings on the Task 114 paper
  loop and the consumer model probabilities go to D-175 and Task 124.
- **Workflow friction (029 Part 3).** Steps that needed leaving Mantua or
  re-entering numbers go to Task 123 (the control surface) and Task 122.
- **Risk policy (029 check 5).** Limit literals found outside the policy
  go to Task 118.
- **Read-only proof (029 check 10).** Any order, cancel or send path found
  reachable from Stage 2 code goes to Task 119 and the gate's check 8.
- **Event monitoring and chat (029 checks 9, Part 3).** Alert latency and
  faithfulness findings go to Task 122.
- **Independent review (029 Part 4).** Each unresolved finding is listed
  with the task that owns it.

## Task list

Numbers 115–126 are free on `main` and on every remote branch
(checked 2026-11-23). Task 126 is the gate. Each task is P1 unless
marked, and each follows the engineering standards of Stage 2: tests
first, files under 150 lines, purpose statements, seeded randomness,
lint and typecheck before every commit, architecture notes.

**Owner-gated** marks a step the agent prepares and stops at.

### Order of work

1. **Decisions first:** D-169 to D-176 (signed 2026-11-24), then the Stage 2 gate's sign-off
   and its readiness list.
2. **Read side and accounts:** 115 and 116, which can run in parallel.
3. **Controls before any order path:** 117, 118 and 120.
4. **The order path:** 119, then 121.
5. **Around it:** 122, 123 and 124 (124 waits on D-175).
6. **Rehearsal:** 125, on a fork and Arc Testnet. Nothing touches Arc
   Mainnet before it passes.
7. **The gate:** 126, with the live pilot.

If D-169 chooses "no live venue in Stage 3" (option E), Tasks 115, 119
and 121 stop at the rehearsal, and the gate is run on rehearsal evidence
only (see [the gate](#task-126--stage-3-gate-users-keep-control-of-capital-permissions-and-risk)).

### Task 115 — Mantua's own markets as a venue: adapter, contract specs, costs and liquidity

**Description.** Task 012's adapter interface left room for an AMM venue
(`docs/venues/mantua-onchain.md`). This task builds the Mantua Arc
adapter, read-only: a derived book (a ladder of quoter calls at fixed
sizes, fee included and stated), block number and block time in place of
sequence numbers, and market status from the hook (in play, FINAL). It
writes Task 013 contract specs for Mantua markets from the factory and
resolver (payout per share, void and INVALID rules, settlement source),
a Task 016 fee schedule from the Dynamic Market Hook (D-105: 0% in the
regular season, dynamic in the playoffs) plus gas, and Task 017
liquidity labels from the ladder. EV, calls, sizes and previews then
work on Mantua markets with no new formula.

**Success criteria.**

- The adapter passes Task 012's adapter tests, with the AMM differences
  stated: derived book, no sequence numbers, quoter as the executable
  price.
- Every Mantua market has a complete Task 013 spec, and
  `payout_probability` handles void and INVALID.
- Task 016 costs and Task 017 capacity for a Mantua market match a
  fork's quoter within one base unit at every ladder size.
- A preview (028) on a Mantua market shows every section from the
  existing modules.

**Failure conditions.**

- A price or cost computed in the adapter instead of from the quoter or
  the source module.
- A pool treated as having YES as token0 without checking (the ordering
  trap in `market-pool.ts`).
- Any write to the chain.
- Reading a pool on the current hook (`0x5E9a…28c0`) before its Task 076
  security sign-off is closed (P0 audit P0.1-5), without saying so.

**Edge cases.** A market whose pool has no liquidity; a fee that changes
between quote and fill (playoffs); the hook's in-play freeze and FINAL
halt; a stale registry keeper (K-01); a game postponed after the market
opens; a combo market (D-119), which is out of scope unless D-175 says
otherwise.

**Owner decisions.**

- **Owner-gated:** opening markets is G-017 (`MARKET_SIGNER_PRIVATE_KEY`,
  the staging drill, dogfood, the funded run). The adapter is built and
  tested on a fork and on Arc Testnet; it reads Mantua Mainnet only once
  markets are open.
- **Owner-gated:** `VENUE_DATA_ENABLED`-style switch for the Mantua feed
  (a new repo variable, off by default).
- Whether Mantua venue data stays operator-only (D-170).

**Readiness hook.** Expected 029 items on Task 012 feed health and Task
013 spec completeness (029's production audit already reports replay
contracts with no spec at the window's start).

### Task 116 — Live accounts, custody and reconciliation on Arc

**Description.** Live accounts in the Task 022 ledger for the two kinds
of capital: the user's own wallet and the agent wallet. An address-only
reader for Arc (USDC balance, outcome-token balances, the user's
transactions with Mantua's contracts), with no key. Live ledger events
are written from receipts. Reconciliation runs against the chain for
every live account on a schedule and after every order and settlement.
Gas paid in USDC is recorded as a cost.

**Success criteria.**

- A live account is linked to one address, proven by a signature from
  that address, and never to an address Mantua merely knows about.
- Balances and positions derived from the ledger equal the chain's, to
  the base unit, after every order, settlement and withdrawal.
- Paper and live stay separate in every balance, position and total
  (Task 022's tests extended).
- Every live read is written to the audit log (Task 022's rule).

**Failure conditions.**

- A reader that accepts or stores a private key, seed phrase or trading
  API key.
- A ledger event written from Mantua's intent rather than a receipt.
- A reconciliation difference left unexplained, or a report marked final
  with one.
- Showing one Arc USDC balance as two (the 6-decimal ERC-20 view and the
  18-decimal native gas view are the same balance).

**Edge cases.** Deposits from outside Mantua (by design not listed in
Activity, but they must reconcile); a transfer out made outside Mantua;
a reorg or a dropped transaction; an RPC outage during reconciliation
(stored as "chain issue", as 022 does for a venue outage); dust; gas
sponsored by Circle's Gas Station or a paymaster (no USDC debited); an
address shared by two Mantua accounts (refused).

**Owner decisions.**

- **Owner-gated:** approval of the Arc reader. D-167 held a live reader
  for Polymarket; Mantua's own chain has no third-party terms, but the
  owner approves each reader under Task 022's rule.
- **Owner-gated:** `PORTFOLIO_RECONCILIATION` for live accounts, and
  `PORTFOLIO_DATA_KEY` (unchanged; owner-held).
- The custody model (D-171).

**Readiness hook.** Expected 029 items on the Task 023 tie-out and Task
022 reconciliation ("none connected" today).

### Task 117 — Permissions, delegation and revocation

**Description.** One permissions model for live accounts. Roles: the
account holder, the agent acting under a mandate, and the operator
(kill switches only). A **mandate** is a grant from the account holder
to the agent: which markets and sides, the maximum per order, per day
and in total, the expiry, and whether each order still needs the
holder's confirmation (D-172). Grants, changes and revocations are
insert-only, with the time and the signature of the holder. The existing
agent policy (`agent_policies`, D-109) is either folded into the mandate
or kept as its read model (decided in the build, recorded).

**Success criteria.**

- Every live order names the actor (holder or agent), the mandate if
  any, and the preview it came from.
- A revocation takes effect before the next order is accepted, with no
  operator step, and is proven by a test that races an order against a
  revocation.
- An expired mandate places nothing.
- The agent has no tool that writes a mandate or a limit (D-109's rule
  carried over).

**Failure conditions.**

- Any order by the agent outside an active mandate.
- A mandate that loosens a user's own limits or Mantua's.
- A grant without the holder's signature, or one inferred from a chat
  message.
- A mandate or revocation that can be edited in place.

**Edge cases.** A mandate revoked while an order is in flight (the
in-flight order completes or fails on its own terms; nothing new
starts); two devices granting and revoking at once; a mandate for a
market that is postponed; a user who deletes their account (every
mandate revoked first); a mandate set to expire during a game.

**Owner decisions.** D-172 (the agent's authority), and **owner-gated:**
whether mandates are offered to anyone but the owner in Stage 3 (D-170).

### Task 118 — Live pre-trade limits and spending caps

**Description.** The live checks, run at execution and independent of
the preview: the risk policy (`docs/risk/policy.json`, with a new
`live` section of absolute dollar caps per order, per day and in total
at risk), the account's own tighter limits, the mandate's caps, Task
024's `check_exposure`, Task 026's `risk_status` on live equity, and the
existing per-wallet spending cap (`checkSpendingCap`, D-009). On-chain
allowances are exact (no unlimited approvals), so a contract can never
pull more than the order.

**Success criteria.**

- Every limit lives in the policy file or in the account's insert-only
  limit records, and nowhere else (Task 026's code search extended).
- A user's limit can only tighten Mantua's; a loosening of the account's
  own limit follows Task 026's rule (confirmation plus the delay).
- The execution-time check refuses an order that passed its preview if
  anything changed since: limits, exposure, risk status, mandate, kill
  switch.
- Allowances granted for an order equal the order's maximum cost.

**Failure conditions.**

- A limit literal outside the policy or the account's records.
- Any path that places a live order without running the execution-time
  check.
- An unlimited token approval.
- The agent editing the policy, a limit or a cap.

**Edge cases.** Limits tightened while positions exceed them (shown as
breached; nothing is forced, as in Task 026); a deposit during the day
(caps are dollars, percentages are of equity at the period's start); a
capital floor reached mid-week; two orders racing for the last of a
daily cap (one is refused, proven by a test).

**Owner decisions.**

- **Owner-gated:** the values of the live caps (D-173). A new policy
  version that adds them only tightens, so it takes effect at once; any
  later raise needs the owner's confirmation and the 24 h delay.
- **Owner-gated:** the capital floor, still not set in the policy.

**Readiness hook.** 029 check 5 (limit literals outside the policy).

### Task 119 — Live order execution

**Description.** The live order path, behind `LIVE_EXECUTION` (owner
switch, off by default) and per-account enablement. From a confirmed,
valid preview (028): the execution-time checks (118), then the
transaction built from the preview (on an AMM venue: a swap with a
minimum output from the preview's limit and a deadline no later than
the preview's expiry), signed by the account holder's wallet or by the
agent wallet under its mandate (D-171, D-172), submitted, and tracked
from pending to confirmed, failed or replaced. Fills, fees and gas are
written to the ledger from the receipt (116). One preview backs at most
one order (Task 027's unique index), and a retried submission can never
send twice.

**Success criteria.**

- 100% of live orders carry a confirmed, valid preview by their account
  holder, the actor and the mandate, proven in tests and checked in
  production by the gate.
- A price moved past the limit makes the order fail on-chain with no
  fill, and the failure is recorded with its reason.
- Idempotency: a network retry, a double click or a second device sends
  nothing twice.
- The order states are one-way (Task 027's lifecycle, plus `submitted`
  and `replaced`).
- The paper-vs-live comparison (027) receives live fills.

**Failure conditions.**

- Any live order without a valid confirmed preview, or with a size or
  limit different from the preview's.
- A transaction built with no price limit or no deadline.
- Any code path to an external venue's order, cancel or transfer
  endpoint (D-164, D-167).
- A live order counted as paper, or the reverse.
- Retrying a failed order automatically.

**Edge cases.** A transaction stuck pending (Circle's accelerate or
cancel, or the user's wallet's replace); a nonce gap; an RPC outage
between sign and send; the hook's in-play freeze or FINAL halt arriving
between preview and send; the fee changing between quote and fill;
a partial fill (impossible on one AMM swap; the test states it); a kill
switch tripped while an order is in flight; the preview expiring while
the user's wallet prompt is open.

**Owner decisions.**

- **Owner-gated:** `LIVE_EXECUTION`, and enabling each live account.
- **Owner-gated:** the first live order on Arc Mainnet is placed by the
  owner, from their own account, after Task 125 passes.
- In-play live orders (D-175, row S-5: recommended pregame only for orders that open or add to a position).

**Readiness hook.** 029 check 8 (preview rule) and check 10 (no order
paths reachable from Stage 2 code).

### Task 120 — Kill switches and automatic halts

**Description.** Three levels, each stopping new live orders only:

- **global**, held by the owner: the existing `MANTUA_KILL_SWITCH` and
  runtime key, extended to cover the Stage 3 path;
- **per account**, held by the user: "stop all live trading on my
  account", one action from any screen and from chat;
- **per mandate**, held by the user: stop the agent without revoking the
  mandate.

Automatic halts trip the account or global switch on named triggers: a
reconciliation difference, stale market data at execution, Task 026's
30% drawdown response or a loss limit, an order failing in a way the
code does not recognise, and a resolver dispute on a held market. A
human resets every halt: the owner for global, the user for their
account.

**Success criteria.**

- Each level stops new orders within a measured time (target: before the
  next order is accepted), proven in rehearsal and in the gate's drills.
- While any switch is on, withdrawals to the holder's own address and
  redemptions of settled positions still work, proven by tests and
  drills.
- Every trip and reset is recorded insert-only with who, when and why.
- No halt forces a trade or closes a position.

**Failure conditions.**

- An order accepted after a switch was on.
- A switch that blocks a withdrawal or a redemption. (Today's global kill
  switch blocks every write method, agent sends included; Stage 3 must
  exempt the holder's own withdrawal and redemption paths, or D-174 must
  accept the gap.)
- A money loop the switch does not reach. Today the GET crons for combos,
  resolution, live-sync and the paper loop keep running with it on
  (inventory above); each is either covered or listed as exempt with its
  reason.
- An automatic halt that resets itself.

**Edge cases.** The runtime key unreachable (Upstash outage: fail closed
for new orders); a switch tripped while a transaction is pending; two
triggers at once; a user's switch tripped by the agent's own failure; a
global switch left on across a deploy.

**Owner decisions.** D-174 (levels, triggers, resets and the withdrawal
rule). **Owner-gated:** every global trip and reset in production.

### Task 121 — Settlement, redemption and withdrawal

**Description.** From resolution (D-104, Task 044) to money back in the
user's wallet: the resolver's outcome recorded as a settlement event
(Task 013 checks), winning shares redeemed (Task 028 "market
redemption"), void and INVALID handled per spec, P&L closed (023), the
position's attribution (025) and the thesis review (021) run, and the
paper-vs-live comparison updated. Withdrawal from an agent wallet to the
holder's own address, and from Mantua's contracts, is always available.

**Success criteria.**

- Every settled live position is redeemed or shown as redeemable, with
  the amount, within a stated time of the on-chain resolution.
- Void and INVALID pay out per spec, tested on a fork.
- Task 023's tie-out passes for every live account and period after
  settlement.
- A withdrawal to the holder's own address succeeds under every kill
  switch.

**Failure conditions.**

- Funds stuck with no recorded reason.
- A settlement written before the on-chain resolution, or one that
  differs from it.
- A withdrawal sent to an address other than the holder's verified own
  address.

**Edge cases.** A dispute window that delays resolution (D-104); a
manual override on resolution; a score correction after settlement
(D-166 rule 4 is Polymarket's; Mantua's own rule comes from its
resolver); redemption gas when the wallet holds only the winnings; a
user who has revoked everything and wants only to withdraw; an agent
wallet with dust.

**Owner decisions.** Whether redemption is automatic or one tap by the
user (recommended: one tap, with automatic redemption as a later
mandate option). **Owner-gated:** any manual resolution override
(existing D-104 path).

### Task 122 — Live monitoring, reports and incidents (P2)

**Description.** Stage 2's monitoring carried to live accounts, always
labelled LIVE: positions, P&L, exposure and risk status (023–026),
events on held contracts (031), the decision timeline (033), daily,
weekly and season reports (026) for live separately from paper, alerts
on every automatic halt, a stuck order, a reconciliation difference and
a settlement, and incident runbook entries for each.

**Success criteria.**

- Every live number on a screen or in chat traces to its source (Task
  032's faithfulness check covers live answers).
- Reports refuse "final" on a failed tie-out or reconciliation.
- Each alert reaches the holder within a measured time; each runbook
  entry is rehearsed in Task 125.

**Failure conditions.** A live and a paper figure in one total; an alert
that hides the size of a loss; urgency or pressure design.

**Edge cases.** Many alerts at kickoff; an alert while the user's switch
is on; a report for a week with no live orders.

**Owner decisions.** Alert channels (push, email; push needs the
owner-gated VAPID keys).

**Readiness hook.** 029 Part 3 friction and the 031/032 findings.

### Task 123 — The control surface: what the user sees and changes

**Description.** One screen (and the same tools in chat) where the
account holder sees and controls everything Stage 3 lets them: live or
paper mode, balances, open orders, mandates (grant, change, revoke),
their own limits (tighten at once; loosen with the delay), their kill
switch, and withdrawal. It shows what the agent may do, what it did, and
what it is about to do. Desktop and phone, with accessibility checks.

**Success criteria.**

- Every control in this plan is reachable in one action from the
  screen and from chat, and the two read and write the same state.
- A user can always answer from the screen: what can the agent spend
  today, and how do I stop it.
- Accessibility checks pass (as Task 028's do).

**Failure conditions.** A control only the operator can reach; hiding a
breach, a halt or the maximum loss; a loosening that skips the delay; a
default that grants the agent more than nothing.

**Edge cases.** A user with no live account (paper only); a mandate
granted on one device and revoked on another; the screen open while a
halt trips.

**Owner decisions.** **Owner-gated:** whether this surface is
operator-only during the pilot or public (D-170). Display of venue and
consensus data to users stays under D-139 condition 2 and D-164 item 3
for external venues; Mantua's own market data has no third-party terms.

**Readiness hook.** 029 Part 3 friction from the UI and chat runs.

### Task 124 — Older consumer surfaces brought under Stage 3 (scope set by D-175)

**Description.** Carries out the owner's call on each surface in the
inventory above. A surface **in scope** is routed through Stage 3's
preview, checks, mandate, kill switches and ledger. A surface **reused**
keeps its parts (for example the Circle wallet provisioner) behind the
Stage 3 path. A surface **retired** is switched off, its data kept, and
its code removed in its own change.

**Success criteria.**

- After this task, no path moves real value outside Stage 3's controls,
  proven by a static walk from every route and job that can sign or send.
- Retired surfaces leave their history readable.

**Failure conditions.** A surface left live and outside the controls;
data deleted with a retired surface; a surface counted in or out by the
agent.

**Edge cases.** Users with open positions or armed strategies on a
surface being retired (nothing is forced: they are wound down by the
user, or held until settlement).

**Owner decisions.** D-175, row by row. **Owner-gated:** every switch
that turns a surface off in production.

### Task 125 — Execution rehearsal: fork and Arc Testnet

**Description.** The whole live path, run end to end where no real
money moves: an Arc Mainnet fork with real USDC (`arc-foundry`, since
vanilla anvil forks revert on Arc USDC's `transferFrom`) and Arc
Testnet, with fault injection. Every scenario the gate needs, including
the ones that cannot be arranged on demand in production (void,
INVALID, a dispute, a reorg).

**Success criteria.** Every scenario in the gate's list passes in
rehearsal, with a run file; each runbook entry (122) is exercised once.

**Failure conditions.** Any rehearsal step that touches Arc Mainnet
state; a scenario marked passed without a run file.

**Edge cases.** The fork's block time and the hook's time backstop;
Circle sandbox behaviour differing from mainnet (stated, not assumed
equal).

**Owner decisions.** None beyond the rehearsal's dates.

### Task 126 — Stage 3 gate: users keep control of capital, permissions and risk

This task builds no features. It audits Stage 3 (Tasks 115–125), runs a
live pilot with real but capped money on the venue D-169 chooses, has
the result reviewed independently, and prepares a gate decision. The
decision needs the owner's sign-off: the agent prepares it and stops.
Bugs found become new tasks; they are fixed there, and the gate is
re-run.

The question the gate answers is the owner's: **do users keep control of
their capital, their permissions and their risk?** It does not ask
whether live trading makes money. With no approved signal (D-163), EV is
consensus-only and the pilot is expected to lose about its costs.

#### Owner decisions before any audit result

- **The pilot** (D-170, D-173): whose accounts (recommended: the owner's
  own, with the owner's own USDC), the caps, the dates, and the minimum
  sample (recommended: two NFL weeks and at least 20 live orders,
  whichever is later).
- **Who drives:** as in Task 029, the owner opens the production screens
  in the in-app browser pane and types any key into the page; the agent
  drives the steps the owner allows, times them and records friction.
  **The agent never confirms a live order, signs, or sees a key**; the
  owner confirms and signs each one.
- **Switches for the pilot** (repo variables, set by the owner):
  `LIVE_EXECUTION`, the account enablements, the Mantua venue feed,
  `PORTFOLIO_RECONCILIATION` for live accounts, and the Stage 2 switches
  the pilot reads (`TRADE_CALLS_RECORDING`, `THESIS_RECORDING`,
  `EVENT_MONITORING`, `PNL_RECORDING`, `EXPOSURE_RECORDING`,
  `RISK_RECORDING`, `ATTRIBUTION_LIVE`).
- **Independent review:** a separate agent on a different Claude model,
  given only the repo, the run registry, the audits and the pilot
  results, and told the reviewer is a Claude model. Because real money
  moves, the owner also decides whether an external security review of
  the execution path (D-003's recommendation; the launch audit gate was
  signed off without one) is required before the pilot, before raising
  the caps, or not at all.
- **Production reads:** a read-only GitHub workflow (`stage3-audit.yml`)
  with `default_transaction_read_only=on`, as in Tasks 011 and 029, plus
  chain reads by address only.

#### Pre-registered method (written before any audit result)

##### Part 1 — Completion audit

**Scope.** Tasks 115–125 and every item merged in from
`docs/stage-3-readiness.md`. Each success criterion and checklist item
is graded met, partly met or not met, with evidence (a test, a run or a
commit). Repo-wide: tests pass, lint and typecheck are clean on `main`,
and every task doc and architecture section is current.

**Blocking.** A gap blocks only if an integrity check (Part 2) or a
pilot scenario (Part 3) depends on the unmet item.

##### Part 2 — Integrity audit

Any failure here blocks the gate. Every live order in the pilot is
audited: there is no sampling.

1. **Authority.** Every live order has a confirmed, valid preview made
   for its account, contract, side, type, size and limit, confirmed by
   the account holder before the order and within the preview's validity.
   Every agent order (if D-172 allows any) falls inside an active,
   unexpired mandate. No order after a revocation, an expiry or a switch.
2. **Limits.** Every live order passed the execution-time check (118)
   with the policy version in force at its time. Code search: no limit
   literal outside the policy and the accounts' records. The loosening
   tests pass. No account limit is looser than Mantua's.
3. **Kill switches.** Each level was tripped in a production drill during
   the pilot. After each trip, a test order was refused, and a
   withdrawal and (where one was available) a redemption succeeded. Each
   reset was made by the right person. Every automatic trigger fired in
   rehearsal (125).
4. **Money.** For every live account and every period (day, NFL week,
   pilot): the ledger equals the chain to the base unit, Task 023's
   tie-out passes, and every fee and gas cost is recorded. Any
   unexplained difference is a failure.
5. **Custody.** Code search and tests: no Mantua path signs for a user's
   own wallet except as D-171 allows; the agent wallet sends only to the
   allowlisted Mantua contracts and to its holder's verified own
   address; exact allowances only. A secret scan of the repo, logs and
   run files finds nothing.
6. **Signals.** Every live order's EV, call and size rest on signals the
   Stage 1 gate approved; under D-163 every one reads "no approved
   signal". The eligibility list is the only gate on signals.
7. **Paper and live.** No total, report, screen or chat answer adds them
   together; every live figure is labelled LIVE.
8. **Venues.** Code search: no order, cancel or transfer endpoint of
   Polymarket (international), Polymarket US or Kalshi is reachable
   (D-164, D-167).
9. **Records.** The insert-only triggers on live orders, fills, mandates,
   grants, revocations, limit records and switch events exist and are
   enabled in production; no row was changed after it was written.
10. **Settlement.** Every live position settled in the pilot was
    redeemed or is shown as redeemable; nothing is stuck without a
    recorded reason.
11. **Older surfaces.** The static walk of Task 124 finds no path that
    moves real value outside Stage 3's controls, except surfaces the
    owner kept out of scope in D-175, each listed with its row count and
    state.

##### Part 3 — The live pilot and the rehearsal

**The pilot.** On the venue chosen in D-169, on the accounts, caps and
dates the owner sets, from the UI and from chat. The prompt is the
Sunday Investment Desk example used by Task 029, followed through to a
live order when a call is Actionable and the owner chooses to trade, and
through the "no trade" path when none is.

**Scenarios that must be exercised live:** a buy; a close before final;
an order refused by a limit; an order refused for an expired preview; a
price moved past the limit (a failed transaction with no fill); a mandate
granted, used (if D-172 allows) and revoked; each kill-switch level
drilled; a settlement (win or loss) redeemed; a withdrawal to the
holder's own address.

**Scenarios that may be shown in rehearsal only** (they cannot be
arranged on demand): void and INVALID settlement, a resolver dispute, a
reorg or dropped transaction, an RPC outage mid-order, the runtime kill
key unreachable.

**For each step, record:** what the holder did, the screen or command,
how long it took, whether they left Mantua, whether anything was
re-entered, where each number came from, and each friction point
(blocking, major or minor). **A control step passes** when the holder
could see and change it inside Mantua, in one action, and it took effect
before the next order.

**A stop rule, pre-registered:** any integrity failure during the pilot
trips the global switch at once. The pilot resumes only after the fix
and the owner's reset, and the gate is re-run from Part 2.

##### Part 4 — Independent review

The reviewer is asked to break the conclusions: an order the holder did
not authorise; a limit or mandate bypass; a kill switch that did not
stop something; money that does not tie out; a key or signing path the
audit missed; a screen or chat answer that hides a loss, a halt or what
the agent may do; a step that only worked in the test script. Every
finding is recorded with its resolution, or the reason it was rejected.

#### Gate rules (pre-registered)

- **Pass:**
  - both audits are clean, or have only non-blocking gaps;
  - every live scenario was exercised live, and every rehearsal-only
    scenario passed in rehearsal;
  - the pilot reached its minimum sample;
  - the review is resolved.
- **Conditional pass:** as for a pass, but one or more live scenarios
  have only been shown in rehearsal, or the minimum sample was not
  reached. The decision lists exactly what is missing, how it will be
  tested and by when. Live stays at the pilot's accounts and caps until
  the conditions are met.
- **Fail:** any blocking gap or any integrity failure, including a
  single unauthorised order, a single limit bypass, a single
  unreconciled difference, a kill switch that did not stop an order, or
  a blocked withdrawal.
- **If D-169 chose option E** (no live venue in Stage 3), the best
  available result is a conditional pass on rehearsal evidence, with the
  live pilot as its condition.

**What a pass does not decide.** It does not open live trading to other
users, raise the caps, approve a model signal, or open an external
venue. Each is its own owner decision afterwards, and any of them that
puts other people's money in play needs counsel (D-012) first, per
D-170's recommendation.

#### Reporting

- **Sources.** Every number in the gate report carries a source id: a
  run file, a workflow run, a transaction hash, a test or a commit. The
  generator fails on any number without one.
- **Outputs:**
  - the audits: `docs/stage-3-audits.md`;
  - the pilot and rehearsal: `docs/stage-3-pilot.md`;
  - the gate report: `docs/stage-3-gate-report.md`;
  - the decision draft, next free D-number, unsigned;
  - run files: `docs/benchmarks/gate-126-<date>/`.

#### Success criteria

- Completion and integrity audits for every Stage 3 task, with evidence.
- The pilot run on real, capped money from the UI and chat, with every
  step, time and friction point recorded; the rehearsal-only scenarios
  passed on the fork and testnet.
- The independent review done and resolved.
- A gate decision (pass, conditional or fail) prepared for the owner.

#### Failure conditions

- Passing the gate with an integrity failure.
- The agent confirming, signing or submitting a live order, or setting a
  switch.
- Raising a cap or adding an account during the pilot without the
  owner's decision.
- Changing features during the gate.
- Closing the gate without the review or the owner's sign-off.

#### Edge cases

- A pilot week with no Actionable call: the "no trade" path must pass,
  and the live scenarios are run as small deliberate orders the owner
  chooses (recorded as against-the-call where they are).
- A market outage or RPC outage during the pilot: recorded, and recovery
  tested.
- A loss limit or drawdown response triggered by the pilot itself:
  recorded as a control working, not a failure.
- Markets still closed (G-017 open) when the pilot is due: the gate
  waits, or the owner chooses option E's conditional route.

#### Checklist

- [ ] Gate method committed before any audit result (this section)
- [ ] Completion audit (Part 1)
- [ ] Integrity audit (Part 2), including the read-only production audit
- [ ] Rehearsal-only scenarios (from Task 125's run files)
- [ ] Live pilot, UI and chat, through settlement and withdrawal
- [ ] Independent review and resolutions
- [ ] Gate report with every number sourced
- [ ] Architecture update; owner sign-off (agent stops before it)
