# Settling a market by hand (review F-11)

A manual override needs **two independent factors**:

- **The ops key** (`RESOLUTION_OPS_KEY`). It is in Vercel and in the owner's Keychain (`mantua-resolution-ops-key`).
- **The owner's signature** over the exact proposal. It is made with an offline Ethereum key the server never holds.

The server knows only that key's public address (`OVERRIDE_OWNER_ADDRESS`). It refuses an address that is one of its own signing keys: the resolver, seeder, keeper or market signer.

Without `OVERRIDE_OWNER_ADDRESS`, overrides are **closed**: the routes answer 503 `OWNER_AUTH_NOT_CONFIGURED`. Hold and release are unchanged.

## One-time setup (owner only)

**Status: not done.** The keystore has not been created, and `OVERRIDE_OWNER_ADDRESS` is not set, so overrides are closed.

The rule for every step: **the private key and its password never reach the application, the repository, Vercel, a server, a chat, or an AI agent.** Only the public address leaves your hands.

### 1. Choose where the key lives

Best to worst:

1. **A computer that never runs Mantua, its development tools or an AI agent** (for example an old laptop kept offline). Install Foundry there (`curl -L https://foundry.paradigm.xyz | bash`, then `foundryup`).
2. **A separate macOS user account** on this Mac, used only for signing. Other accounts' processes, including any agent running as your usual user, cannot read its files.
3. **Your usual account**, as a last resort. Then use the macOS **Terminal app that you open yourself**, never a terminal tab opened or driven by Claude or another agent. The keystore file is encrypted, so anything that can read your files gets only ciphertext, and the password is what protects it.

### 2. Create the keystore

In that Terminal:

```bash
cast wallet new ~/.foundry/keystores mantua-override-owner
```

`cast` asks for a password twice. Use a long passphrase (6+ random words) that you use nowhere else. Typing is hidden. `cast` prints the new **address**. Write it down: it is public.

Do not use `--unsafe-password`, an environment variable or a file for the password: those leave it in shell history or on disk.

### 3. Back it up

1. Copy `~/.foundry/keystores/mantua-override-owner` (the encrypted file) to **two** places kept apart, for example two USB drives in different locations.
2. Store the password separately from both copies: a password manager, or paper in a third place. A keystore and its password kept together protect nothing.
3. Check each copy opens:

   ```bash
   cast wallet address --keystore /Volumes/<drive>/mantua-override-owner
   ```

   It asks for the password and must print the same address.

### 4. Give the server the address (public)

Either in the Vercel dashboard (project **test-mantua** → Settings → Environment Variables → Add, name `OVERRIDE_OWNER_ADDRESS`, value the address, environment **Production** only), or from the repository root:

```bash
vercel env add OVERRIDE_OWNER_ADDRESS production
```

Then redeploy production (Deployments → the latest production deployment → Redeploy). Production deploys count toward the Hobby plan's daily limit.

The server refuses the address if it equals any of its own keys (resolver, seeder, keeper, market signer, admin): proposals then answer 503 with that reason.

Optional, same way: `OVERRIDE_REVIEW_DELAY_MINUTES` (default 30, minimum 10) and `OVERRIDE_AUTH_TTL_HOURS` (default 24).

### 5. Prove the path without settling anything

1. Propose against any already-settled market (step 1 under "Each override" below). The answer must be 200 with a message to sign, not 503 `OWNER_AUTH_NOT_CONFIGURED`.
2. Sign it in your own Terminal with `npm run override:sign -w @mantua/server -- proposal.json`. The script checks that the signature recovers the expected address before printing it.
3. **Cancel** the proposal (step 5 below). Do not execute.

That proves the address is configured and your keystore signs for it, without settling a market.

### If the key is lost or exposed

- **Lost** (both copies, or the password): create a new keystore (steps 2–3), set the new address and redeploy. Pending proposals signed by the old key can no longer be executed.
- **Exposed or suspected:** remove `OVERRIDE_OWNER_ADDRESS` in Vercel and redeploy. Overrides are closed again at once. Then create a new key. The ops key alone still cannot settle anything.

## Each override

1. **Propose** with the ops key. Name the market, the action, the outcome (0 = YES won, 1 = NO won), a note, and the evidence you checked:

   ```bash
   curl -sS -X POST https://mantua.ai/api/ops/resolution/override/propose \
     -H "authorization: Bearer $(security find-generic-password -s mantua-resolution-ops-key -w)" \
     -H 'content-type: application/json' \
     -d '{"marketId":"0x…","action":"resolve","outcome":0,"note":"…","evidence":"official box score: https://…"}' \
     > proposal.json
   ```

   The answer holds the authorization id and the exact message to sign. The message names the chain, market, action, outcome, the evidence hash, a nonce and the validity window. An audit row is written.

2. **Review and sign** on your machine:

   ```bash
   npm run override:sign -w @mantua/server -- proposal.json
   ```

   The script shows every line of the message. Then `cast` asks for the keystore password, and the script prints the signature.

3. **Wait out the review delay.** It starts when the proposal is made. Executing early answers 425 `REVIEW_DELAY`.
4. **Execute** with the ops key, the same market, action and outcome, the authorization id and the signature:

   ```bash
   curl -sS -X POST https://mantua.ai/api/ops/resolution/override \
     -H "authorization: Bearer $(security find-generic-password -s mantua-resolution-ops-key -w)" \
     -H 'content-type: application/json' \
     -d '{"marketId":"0x…","action":"resolve","outcome":0,"authorizationId":"…","ownerSignature":"0x…"}'
   ```

5. **Cancel** a proposal you no longer want: `POST /api/ops/resolution/override/cancel` with `{"authorizationId":"…","note":"…"}`.

## What the server checks

On execution, in order:

- the owner address is set and is not a server key;
- the market is known and still resolvable;
- the authorization exists and is not cancelled or used;
- the review delay has passed;
- the authorization has not expired;
- the request matches what was signed (chain, market, action, outcome);
- the stored row still matches its own message and evidence hash;
- the signature recovers the owner address.

The authorization is then used up atomically, **before** anything is sent, so a replay or two concurrent calls cannot settle twice. A failed transaction still uses it: propose again.

Each refusal writes a failure audit row. The `resolutions` row and the audit row carry the authorization id, evidence hash, nonce, owner address and signature. The `override_authorizations` table (migration 0088) refuses deletes, and refuses any change to a used or cancelled row or to a bound field.

## Why an automated service cannot do both

The ops key is held by the server and the owner, so it alone settles nothing. The owner key is held by neither the server nor any automation. Signing needs the keystore file and its password typed by a person.

A leak of the whole Vercel environment gives the ops key and every server signing key, but not the owner key.

## Residual risk

- **The owner's machine.** If it is compromised while the keystore is unlocked, both factors fall together. Sign on a machine you trust, and keep the keystore password out of the shell history and the Keychain.
- **One person.** This guards against a stolen server secret or automation, not against the owner. There is no second person.
- **The delay is short on purpose** (30 minutes by default) so a founder can still settle a market the same day. Lengthen `OVERRIDE_REVIEW_DELAY_MINUTES` if you want more time to notice a proposal you did not make. Every proposal writes an audit row.
- **Raw-key recovery** (calling the Resolver directly with its signer, outside this route) is still possible for whoever holds the resolver signer. It stays recovery-only and is reconciled afterwards (D-104).
