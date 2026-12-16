# Settlement keys: threat model and separation plan (Track A5)

Written 2026-12-16 for the strategy gap analysis
(`docs/strategy/quant-and-market-infrastructure-gap-analysis.md`, Track A).
This is a plan only. No key, contract, role or environment variable was
changed to write it. Every step below needs the owner, and any contract
change needs an independent security review first.

## 1. Today

One externally owned account does five jobs on Arc:

| Job                                     | Where                                                                    | Power                                         |
| --------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------- |
| Resolver `signer`                       | `contracts/src/markets/Resolver.sol` (`onlyAuthorized`)                  | freeze, resolve, void any market              |
| Resolver `operator`                     | same (`onlyOperator`)                                                    | rotate the signer, also `onlyAuthorized`      |
| Dynamic market hook operator and keeper | `server/src/lib/v4-contracts.ts` (`operator` = `keeper` = `0x4EF8…12C3`) | fee inputs, pause                             |
| Market creator and seeder               | `server/src/lib/sports/markets-onchain.ts`                               | creates markets, seeds and reclaims liquidity |
| Server hot key                          | `MARKET_SIGNER_PRIVATE_KEY` in Vercel (`server/src/env.ts`)              | all of the above, from any server instance    |

Resolution is a plain contract call from that address. Nothing binds a
resolution to a rule hash, a chain, an evidence bundle or a nonce, and the
D-104 dispute window is enforced by the server, not on chain (security
review I-02).

Related exposures fixed or reduced in Track A:

- A1: the manual override, hold and release now need `RESOLUTION_OPS_KEY`,
  no longer the `CRON_SECRET` that cron-job.org and GitHub Actions hold.
- A2: one settlement run at a time (lease), and a read-only database vs
  chain reconciliation report.
- A3: a market is never settled by the server under terms it did not open
  with.

## 2. Threats

| #   | Threat                                          | Today's result                                                                                                                   | Detect                                                                               |
| --- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| T1  | Hot key leaked (Vercel env, logs, a dependency) | Attacker freezes and resolves any market wrongly in two transactions, with no on-chain delay; can also move fee inputs and pause | `Resolved` events with a caller and no matching `resolutions` row; A2 reconciliation |
| T2  | Server compromised (code or env)                | Same as T1, plus the server's own gates are bypassed                                                                             | Same                                                                                 |
| T3  | Wrong outcome from the single feed (ESPN)       | Settles wrongly after the dispute window unless an operator holds it                                                             | Correction monitoring (not built, D3)                                                |
| T4  | Operator mistake through the override           | Wrong market settled; audited                                                                                                    | Audit log, A2                                                                        |
| T5  | Key lost                                        | No settlement, no rotation (operator is the same key)                                                                            | Settlement stops                                                                     |

T1 and T5 are the worst: one secret is both the thing to protect and the
only way to recover.

## 3. Target separation

| Role                                      | Holder                                                                                                            | Why                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Resolver `operator` (rotates the signer)  | Owner-held key or a 2-of-3 multisig, offline                                                                      | Recovery survives a server compromise                 |
| Resolver `signer` (freeze, resolve, void) | A managed signing key (Circle developer-controlled wallet, or a cloud KMS), called only by the settlement service | The raw key never sits in an env var                  |
| Hook keeper (fee inputs)                  | Its own key, separate from the signer                                                                             | A fee key leak cannot settle markets, and the reverse |
| Market creator and seeder                 | Its own funded key                                                                                                | Holds operating USDC; no settlement power             |

## 4. Steps, in order

1. Inventory: confirm on chain which address holds each role today
   (read-only calls to `Resolver.signer()`, `Resolver.operator()`, the hook
   operator and keeper). Record them here.
2. Move the Resolver `operator` to an owner-held key or multisig
   (`setOperator` is two-step). No server change. This alone fixes T5 and
   limits T1 to "settle wrongly until rotated".
3. Give the keeper its own key (hook `operator` call; check whether the hook
   allows it without a redeploy).
4. Give creation and seeding their own key, and change the server to use it
   for those paths only (`markets-onchain.ts`).
5. Move the signer to a managed key. The server already sends Arc
   transactions through Circle (`server/src/lib/circle/execute.ts`), so a
   developer-controlled wallet with a policy restricted to the Resolver is
   the likely route; check its signing latency against the sweep.
6. Later, and only with a contract review: signed attestations bound to
   chain id, contract, market id, outcome, rule hash (A3) and a nonce, and
   an on-chain delay between freeze and resolve.

Each step is reversible by the operator until step 6. Test each on the
rehearsal path first (Stage 3 plan, D-169..D-176).

## 5. Owner answers (D-187, 2026-12-16)

- Resolver operator: a single offline owner key, the deployer key
  (`0x4EF8…12C3`), used only to rotate the signer. No multisig.
- Signer: a Circle developer-controlled wallet, limited to the Resolver.
  No cloud KMS. Circle cannot scope a Gas Station policy to a contract, so
  the limit is enforced by the server (§6, step 2).
- Signed attestations (step 6): after an independent contract review.
- Settlement delay on the Circle signing path: measured when the server
  path was built (§6).

## 6. Switching settlement to the Circle signer (D-187)

The server path is built (`server/src/lib/sports/circle-resolution-signer.ts`,
wired in `liveResolutionSubmitter`). With `RESOLUTION_SIGNER_WALLET_ID` and
`RESOLUTION_SIGNER_ADDRESS` set, freeze, resolve and voidMarket go through
the Circle wallet, only to the Resolver. Each call is simulated from the
wallet's address first and counts only on a confirmed receipt. The raw key
is never used for settlement while these are set. Until
`Resolver.signer()` is the wallet's address, every settlement call is
refused with the reason, and nothing is sent.

In order:

1. `npm run resolution:create-circle-signer -w @mantua/server` creates one
   SCA wallet on Arc in the configured wallet set and prints its id and
   address. It refuses if a wallet is already configured.
2. No console change. Circle's Gas Station cannot limit sponsorship to a
   contract or a wallet: a network has one default policy, only the
   default sponsors, and its only settings are spend limits and a list of
   blocked addresses (Circle policy-management docs, read 2026-12-16). The
   settlement wallet shares policy `93ca4d05…` and its daily limits with
   the agent wallets. The Resolver-only limit is the server's: the
   submitter calls only the Resolver, and the allowed-target check refuses
   anything Circle is asked to call outside the known contracts.
3. Set both variables in Vercel production and redeploy.
4. The owner calls `setSigner(<wallet address>)` from the operator key
   (`0x4EF8…12C3`), on the rehearsal path first.
5. `npm run resolution:circle-signer-check -w @mantua/server` must show
   "Circle can settle." It is read-only: it shows the Resolver's roles, the
   Circle wallet, readiness, and how long recent Circle contract calls on
   Arc took to confirm.

Step 1 done 2026-12-16: the Circle settlement wallet is
`c6101645-663b-5723-80c4-64e29d9b0f62`, address
`0x3a287d9f20ea73b5a4f03ccb08663dd89c030786` (SCA on Arc, wallet set
`ef36d9d9…`). The check sees it and reports only that `setSigner` is
still to do.

Step 4 done 2026-12-16, after a fork rehearsal (signer changed, operator
unchanged, the wallet passes the permission check, others are refused):
the owner signed `setSigner(0x3a28…0786)` from the operator key, tx
`0x393ec6a8adf105e3416a1b3f8094c1b81d16015872085194b8d112a2c1916cfb`, Arc
block 36737205. The check then reported "Circle can settle."

Measured 2026-12-16 with the check: the one completed Circle contract call
on Arc confirmed 3.0 s after it was created. The sweep sends settlement
calls one after another and waits up to 90 s for each receipt.

## 7. Keeper and seeder keys (D-188)

The keeper uses `KEEPER_PRIVATE_KEY` and skips every tick until the
registry's `keeper()` is that key's address. The seeder is a Circle wallet
(`SEEDER_WALLET_ID`, `SEEDER_ADDRESS`) used for creation, registration,
seeding, reband and reclaim. It calls only the markets contracts, each
simulated first, and counts a call only on a confirmed receipt.

In order, each checked with `npm run markets:key-check -w @mantua/server`:

1. Generate the keeper key: Keychain service `mantua-keeper-key`, Vercel
   sensitive.
2. `npm run markets:create-circle-seeder` and set both seeder variables in
   Vercel.
3. Rehearse on an Arc fork: `setKeeper(keeper)`,
   `proposeOperator(seeder)`, `acceptOperator()` from the seeder.
4. The owner sends `setKeeper` and `proposeOperator` from the deployer key.
5. `npm run markets:accept-registry-operator` (the seeder accepts, through
   Circle).
6. Fund the keeper with gas USDC and the seeder with operating USDC.

**Status, 2026-12-16 (steps 1–5 done, step 6 half done):**

| Step              | Result                                                                                                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Keeper key     | `0xcC42C2E5D269708E8263bf28c9b8Ba4Ae104D6b0`; Keychain `mantua-keeper-key`; Vercel `KEEPER_PRIVATE_KEY` (sensitive)                                                                                              |
| 2. Seeder wallet  | Circle `945b8940-aa65-5b57-9fc9-4c5f7332074a`, address `0x77cb5d60837fbbcb0d7ea2fcb4c36ffab26781ba`                                                                                                              |
| 3. Fork rehearsal | All three calls succeeded; the seeder then registered a pool; the old key's `updateMarket` reverted `NotKeeper`                                                                                                  |
| 4. Owner's calls  | `setKeeper` tx `0x0988e8e6a31b3a478b35916d2b354fcdf382a304fd237015503d4b4529c0dfbd` (block 36741375); `proposeOperator` tx `0xb523641c7a07d3d9608fe9e36cfa2d29f507cce843135d9ccf01457fec05ee28` (block 36741408) |
| 5. Seeder accepts | `acceptOperator` through Circle, tx `0xc032d82c84488f1c0b1949b4b32e940ac8393c1a63aff39f03a3e3ab376917e2`                                                                                                         |
| 6. Funding        | Keeper: 1 USDC, tx `0xaf03b27fe5f48beb1f57bfb2a2070dd6f10d5ae381080c254f69399a29f8f30f`. Seeder: not yet                                                                                                         |

`markets:key-check` passes: keeper ready, seeder ready.

On mainnet, calls simulated from the deployer key now fail. Its
`registerPool` and `setKeeper` revert `NotOperator` (`0x7c214f04`), and its
`updateMarket` reverts `NotKeeper` (`0xf512b278`).

`SEEDER_WALLET_ID` and `SEEDER_ADDRESS` are **not** set in Vercel. The
owner chose (2026-12-16) to set them only after the seeder holds its
operating USDC. With them set and no funds, every sweep would create and
open markets that it cannot seed, and would spend the shared Gas Station
limits doing so.

To turn the seeder on, in order:

1. Fund the seeder.
2. Set both variables in Vercel.
3. Redeploy.
4. Run `markets:key-check`.
