# Settling a market by hand (review F-11)

A manual override needs **two independent factors**:

- **The ops key** (`RESOLUTION_OPS_KEY`). It is in Vercel and in the owner's Keychain (`mantua-resolution-ops-key`).
- **The owner's signature** over the exact proposal. It is made with an offline Ethereum key the server never holds.

The server knows only that key's public address (`OVERRIDE_OWNER_ADDRESS`). It refuses an address that is one of its own signing keys: the resolver, seeder, keeper or market signer.

Without `OVERRIDE_OWNER_ADDRESS`, overrides are **closed**: the routes answer 503 `OWNER_AUTH_NOT_CONFIGURED`. Hold and release are unchanged.

## One-time setup (owner)

1. Create the owner key as an encrypted Foundry keystore, on your own machine, typing the password yourself:

   ```bash
   cast wallet new ~/.foundry/keystores mantua-override-owner
   ```

   Keep a second copy of the keystore file and password apart from the first. This key never goes into Vercel, `.env`, GitHub or a chat.

2. Put its **address** (public) in Vercel as `OVERRIDE_OWNER_ADDRESS` and redeploy.
3. Optional settings:
   - `OVERRIDE_REVIEW_DELAY_MINUTES` (default 30, minimum 10);
   - `OVERRIDE_AUTH_TTL_HOURS` (default 24).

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
