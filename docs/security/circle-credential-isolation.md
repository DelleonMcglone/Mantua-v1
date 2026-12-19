# Circle credential isolation: seeder, settlement signer and customer wallets

**Status: decided 2026-12-19 (D-192.2): Option A for the seeder and the settlement signer. Nothing is created yet.** The investigation below stands. No Circle account, wallet, key or policy was created or changed, and no money moved. Every step below that creates an account, moves a wallet role or costs money needs the owner's approval.

## 1. Today: one credential reaches every wallet

The server builds one Circle client (`server/src/lib/circle/client.ts`, `getCircleClient()`) from one pair of secrets in the one Vercel project:

| Secret                                    | Reaches                                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| `CIRCLE_API_KEY` + `CIRCLE_ENTITY_SECRET` | every developer-controlled wallet in the Circle entity (developer account) |

That entity holds three roles:

| Role                       | Wallet                                          | What a thief could do with it                                                                         |
| -------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Customer agent wallets     | wallet set `CIRCLE_WALLET_SET_ID` (`ef36d9d9…`) | move customers' USDC                                                                                  |
| Seeder / registry operator | `SEEDER_WALLET_ID`, `0x77Cb…81ba`               | register junk pools, unpause pools, withdraw seed (bounded by the seeder's balance and exposure caps) |
| Settlement signer          | `RESOLUTION_SIGNER_WALLET_ID`, `0x3a28…0786`    | sign a wrong settlement for any market the Resolver accepts                                           |

Circle's own documentation sets the boundary:

- **One entity secret per entity.** It secures all developer-controlled wallets in all of the entity's wallet sets. Wallet sets group wallets; they are not a security boundary.
- **Restricted API keys** limit a key by product (Wallets, Contracts, Webhooks: none, read, or read-write), plus an optional IP allowlist. They cannot limit a key to one wallet or one wallet set.
- **Wallets cannot move between entities.** A wallet in a new entity has a new address.
- Entity secret rotation takes effect at once; a lost secret is reset from the recovery file.

So today, one leaked environment (review F-18), one leaked log line with both secrets, or one compromised dependency in the server process reaches customers' funds, the seed and settlement at the same time. The server-side seeder call policy (F-15) and the payout routing limits run in the same process, so they do not hold against a stolen secret used elsewhere.

## 2. Options

| Option                                                                                                                                                             | Boundary it enforces                                                         | Cost                                                                                                                                                                                                                                                  | Effort                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **A. Three Circle entities** (customer, seeder, settlement), each with its own API key and entity secret                                                           | a leak of one entity's secrets reaches only that role                        | Circle account terms for extra developer accounts: **to confirm with Circle** (the current account needed a mainnet upgrade before; see the Circle setup notes). Gas Station: 5% of sponsored gas per entity, a few cents a month at Arc's gas prices | 1–2 days of code; owner console work per entity                                                    |
| **B. A plus a separate runtime** for the operator jobs (seeding, settlement, watchdog) in their own Vercel project, holding only the seeder and settlement secrets | the customer-facing app's environment no longer contains any operator secret | Vercel: a second Hobby project is free, but shares the account's 100 deploys a day                                                                                                                                                                    | 2–4 days: split the cron routes into the new project                                               |
| **C. Restricted keys + IP allowlist** on the current entity                                                                                                        | a leaked API key is useless from other IPs                                   | Vercel static egress IPs need a paid plan                                                                                                                                                                                                             | small. It narrows the key but **not** the entity secret's reach, so on its own it is not isolation |
| **D. Move the settlement signer off Circle** to a key in a managed KMS that signs secp256k1 (cloud KMS or an HSM service)                                          | the signer key never exists as a value anywhere                              | a paid cloud account                                                                                                                                                                                                                                  | 2–3 days; a new dependency and its own access controls                                             |
| **E. Circle-managed key custody options** (for example customer-held key shares)                                                                                   | depends on the product                                                       | requires contacting Circle                                                                                                                                                                                                                            | unknown                                                                                            |

Option C is a useful extra layer, but only A or D changes who can sign. B is what makes A hold against the most likely leak, an environment dump of the one Vercel project.

## 3. Recommendation

1. **Option A for the seeder and the settlement signer, with B.** Keep the customer wallets in today's entity: they cannot move, and moving them would mean new addresses for every customer.
2. **Create the seeder entity before the v3 stack is deployed.** Then the v3 deploy names the new isolated wallet as `OperatorRecovery.primary` from the start. Doing it after means a `ReplacePrimary` change that waits 72 hours and pauses everything.
3. **Restricted keys everywhere** (Wallets read-write only; Contracts and Webhooks none unless used), whatever is decided on A.

## 4. Technical requirements

- **Server:** one Circle client per role instead of `getCircleClient()` for everything:
  - `CIRCLE_SEEDER_API_KEY` / `CIRCLE_SEEDER_ENTITY_SECRET`;
  - `CIRCLE_RESOLUTION_API_KEY` / `CIRCLE_RESOLUTION_ENTITY_SECRET`;
  - the existing pair for customer wallets only.

  The seeder writer, the Circle settlement signer and their scripts (`markets-create-circle-seeder.ts`, `resolution-create-circle-signer.ts`, `markets-key-check.ts`, `resolution-circle-signer-check.ts`) take the role's client. A startup check refuses the same entity secret in two roles.

- **Circle console, per new entity:**
  - register the entity secret and keep its recovery file offline;
  - create a restricted API key;
  - create one wallet set and the role's wallet on Arc (chain 5042);
  - create and **activate** a Gas Station policy for Arc, with spend limits sized to the role. A policy cannot be limited to contracts (Circle offers limits and blocked addresses only; corrected 2026-12-19), so the separate entity is what bounds each role's sponsorship.
- **On chain:**
  - Seeder: if before v3, the deploy's `SEEDER` input. If after, `initiate(ReplacePrimary, <new>)` from the recovery key, 72 hours, `complete()`, `releaseLock()`.
  - Signer: `Resolver.setSigner(<new>)` by the Resolver's operator (the owner's deployer keystore), one transaction.
- **If B:**
  - a second Vercel project from the same repository, building only the operator routes;
  - the cron-job.org jobs repointed to it;
  - the operator secrets removed from the customer app's project.

## 5. Migration implications

- **New addresses** for the seeder and signer. Nothing on chain is funded today, so no balances or positions move. Afterwards, any old wallet balance is withdrawn by its own entity.
- **The old wallets stay valid** in the old entity until their roles are revoked on chain. Revoke first, then retire.
- **Gas Station** sponsorship is per entity; each new policy must be activated, or every transaction is refused.
- **Monitoring:** the seeder capital alerts and the halt watchdog read the configured addresses, so they follow the new ones from the configuration.
- **The customer side does not change.**

## 6. Remaining risks after A + B

- Circle is still a single provider for all three roles: an incident at Circle affects all of them. That is accepted under the D-187 signing decision.
- The owner's Circle console logins control every entity. Use a separate login per entity, each with strong 2FA.
- The keeper key (`mantua-keeper-key`) is a raw key in the operator project's environment. With v3, the worst it can do is end games early (F-8), and only the recovery key can replace it.
- A compromise of the GitHub or Vercel account reaches every project. Account 2FA and the deploy pipeline are outside this boundary.
- Isolation narrows what one leak can do. It does not detect a leak. The seeder capital alerts (unexplained balance change) and the override audit rows remain the detection.

## 7. Owner decisions needed

1. Whether to create the seeder and settlement entities (Option A), and when: before the v3 deployment is cheaper.
2. Whether to split the operator runtime (Option B).
3. Whether to pay for static IPs (Option C) or a managed KMS for the signer (Option D). Neither is required for A + B.

## 8. Decision and next steps (D-192.2, 2026-12-19)

The founder decided: separate Circle entities for the seeder and for the settlement signer, each with its own credentials. The shared-credential risk is not accepted. Customer wallets stay in today's entity.

| Step                                                                                                                                                                                                                    | Who                                                         | State                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------ |
| Confirm with Circle that two more developer accounts are allowed, and what mainnet access and Gas Station billing cost                                                                                                  | founder                                                     | open. Any cost needs approval first  |
| Create the two entities, register each entity secret (recovery file offline), restricted API key, wallet set, one Arc wallet, an active Gas Station policy                                                              | founder (accounts and secrets)                              | open                                 |
| Server: one Circle client per role, with a startup check that refuses the same entity secret in two roles                                                                                                               | agent                                                       | open (a code change with its own PR) |
| Seeder: `initiate(ReplacePrimary, <new seeder>)` from the recovery key, wait 72 hours, `complete()`, `releaseLock()` (`operator-recovery.md`). Everything is paused meanwhile; nothing is funded, so nothing is at risk | founder (recovery key, which needs about 0.01 USDC for gas) | open                                 |
| Signer: `Resolver.setSigner(<new signer>)` from the deployer keystore                                                                                                                                                   | founder                                                     | open                                 |
| Set the role credentials and the new wallet ids in Vercel; re-read the roles; run `markets:key-check`; run both fork rehearsals                                                                                         | agent, with the founder for the secrets                     | open                                 |

Option B (a separate runtime for operator jobs) is not decided. Without it, both new credentials still sit in the one Vercel project, so one environment leak would reach the seeder and the signer, though no longer the customers through the same secret.
