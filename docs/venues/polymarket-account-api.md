# Polymarket (international) — account data access

**Status: documented, not integrated, and held. The owner decided on
2026-11-22 to hold this integration (D-167). No code reads a Polymarket
account.**

Read on 2026-11-22 from `docs.polymarket.com`, the Data API's OpenAPI
file, the official GitHub organisation and the Terms of Use (effective
2026-08-11). One research pass; the facts below were not re-checked a
second time, except the Terms points, which match the 2026-11-05 reading
(`docs/audits/2026-11-05-polymarket-terms-reading.md`). No authenticated
endpoint was called and no account was created.

This is the international, crypto-settled venue on Polygon. Polymarket US
and Kalshi are not covered here; D-164 keeps both closed.

## The short version

- A read-only portfolio tracker can read positions and activity from
  public endpoints by wallet address, with no key.
- Cash is not available from a public API. It is an on-chain token
  balance, or an authenticated call.
- A standard API key carries trading power, takes no scope, and its
  permissions cannot be checked. A read-only key exists, but how to
  create one is not in the current documentation.
- No record carries the fee actually charged on a fill.
- The Terms do not permit trading by persons in the United States. The
  2026-11-05 reading treated Mantua as a US Restricted Person and kept to
  "no wallet, no orders" (D-139 condition 4). A live account on this
  venue is therefore a question for the owner before it is a question of
  engineering.

## 1. Public reads by wallet address (no key)

Host `https://data-api.polymarket.com/v2`. Version 1 was retired on
2026-11-02 and now answers HTTP 410.

| Endpoint            | Gives                                                                                 | Fields a ledger needs                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /v2/positions` | Current positions; `status` selects open, redeemable, mergeable or closed             | `token_id`, `condition_id`, `outcome`, `current_size`, `avg_price`, `entry_cost_usdc` (without fees), `entry_fees_usdc`, `total_cost_usdc`, `status`, `redeemable` |
| `GET /v2/activity`  | Trades, redemptions, splits, merges, rebates; deposits and withdrawals when asked for | `transaction_hash`, `timestamp`, `type`, `side`, `size`, `usdc_size`, `price`, `token_id`, `condition_id`                                                          |
| `GET /v2/trades`    | Fills; takers only unless `taker_only=false`                                          | `transaction_hash`, `timestamp`, `side`, `size`, `price`, `token_id`                                                                                               |
| `GET /v2/value`     | Positions marked to market (not cash)                                                 | —                                                                                                                                                                  |
| `GET /v2/user-pnl`  | A cumulative series including fees, deposits and withdrawals                          | Totals only                                                                                                                                                        |

- **Pagination:** by cursor only (`pagination.next_cursor`), at most 1,000
  rows a page.
- **History:** without `start`, three years back; `start=1` asks for all
  of it.
- **Deposits and withdrawals** appear in activity only with
  `exclude_deposits_withdrawals=false`.
- **Rate limits, per IP:** 800 requests per 10 seconds overall; 200 for
  positions and for activity; 300 for trades. A 429 carries `Retry-After`.
- **Record id:** the transaction hash. The schema has no row id, and
  whether one hash can cover several rows is not stated.

## 2. Which address identifies the account

The account wallet, not the signing key: a Deposit Wallet for accounts
made on or after 2026-05-04, a Proxy Wallet or Safe before that. It is
shown in the profile menu on polymarket.com and is a public address.
Whether the signing address is accepted instead is not stated.

## 3. Cash

- Collateral is **pUSD**, a 6-decimal token at
  `0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB` on Polygon. USDC.e is what
  gets wrapped into it.
- The Data API has no cash endpoint.
- The authenticated `GET /balance-allowance` returns it. Whether that
  figure is already net of resting orders is not stated.
- On-chain, `balanceOf(account wallet)` on the pUSD contract gives the
  balance from any public Polygon RPC, with no key.

## 4. Authenticated access and permissions

- **Level 1:** a wallet signature creates or derives API credentials.
- **Level 2:** key, secret and passphrase sign private requests,
  "including requests that place orders". Cancels need only this level.
- **No scopes.** Key creation takes no scope, the response has no
  permission field, and listing keys returns only ids. There is no
  documented way to check what a standard key may do.
- **Read-only keys.** A `POLY_READONLY_API_KEY` header is a documented
  alternative on one endpoint (a wallet's open orders). How to create
  such a key is not in the current documentation; only the archived
  official client shows the calls, including one that validates a
  read-only key.
- **Session keys** are trading keys that cannot withdraw. They are not
  read-only.
- **Only available with authentication:** resting orders, the collateral
  balance and allowances, and a trade's id, status and fee rate.

## 5. Fees

No record gives the fee charged on a fill. Public rows have no fee field.
The authenticated trade record has a rate in basis points, not an amount.
Positions carry the total of buy fees. On-chain, the exchanges emit a
`FeeCharged` event. The formula is the one Task 016 already holds
(`docs/venues/polymarket-fees.md`).

## 6. Settlement, redemption, voids

- A winning token redeems for 1 pUSD and a losing one for 0, with no
  deadline. A 50-50 resolution redeems at 0.50 each.
- Redemption appears as activity of type `REDEEM`. An unredeemed position
  stays listed with `redeemable` true.
- An automatic redeemer contract exists. Whether it is on by default is
  not stated.
- No dedicated record type for a void is stated.

## 7. Terms

- **Automation:** the Terms bar "robots, crawlers, or similar data
  gathering and extraction tools". They give no explicit permission for
  the documented APIs.
- **Data:** Capital Market Clients, a list that includes financial
  technology companies, may not access the data without a written
  agreement. The owner decided on their own reading that Mantua is not
  one (D-139); Polymarket has given no written answer.
- **Geography:** trading is not permitted for persons in the United
  States and several other countries. The documentation describes
  blocking of order placement; whether read endpoints are blocked is not
  stated.
- No separate API terms exist.

## 8. On-chain alternative

Outcome tokens are ERC-1155 balances on two ledgers, by market version:
Conditional Tokens (`0x4D97DCd97eC945f40cF65F87097ACe5EA0476045`) and the
newer PositionManager (`0x006F54F7f9A22e0000CC2AB60031000000ae9fEF`).
`balanceOf(wallet, tokenId)` gives current units and pUSD `balanceOf`
gives cash. Neither gives history or cost; those come from the transfer,
fill, fee and redemption events.

## What this means for the ledger

| Ledger need                  | Public, by address                             | Gap                                                                         |
| ---------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------- |
| Fills                        | Activity and trades, keyed by transaction hash | No row id: several rows may share a hash                                    |
| Fees                         | None per fill                                  | Estimate from Task 016 and mark it estimated, or read `FeeCharged` on-chain |
| Deposits and withdrawals     | Activity, when asked for                       | —                                                                           |
| Settlement                   | `REDEEM` activity                              | A void has no record type of its own                                        |
| Positions to reconcile       | Positions endpoint                             | —                                                                           |
| Cash to reconcile            | pUSD `balanceOf` on-chain                      | Not from the Data API                                                       |
| Collateral in resting orders | None                                           | Authenticated only. Mantua places no orders, so it expects zero             |

## Recommendation

1. **Do not integrate a live account on this venue now.** The Terms do
   not permit trading from the United States, and Mantua's own standing
   condition is "no wallet, no orders" (D-139 condition 4). Reading a
   live account presumes an account that the earlier reading said Mantua
   should not have. Task 022 is built and tested on paper accounts and
   recorded, anonymized fixtures, and needs no live account to work.
2. **If the owner does approve a live account here**, use public data by
   wallet address only: positions and activity from the Data API, cash
   from the pUSD balance on-chain. No API key at all. A standard key can
   trade and cannot be shown to be read-only, which the Task 022 brief
   rules out.
3. **Fees stay estimated** from Task 016's schedule until the on-chain
   fee event is read, which would be a second, separate integration.
4. **Record ids** would be the transaction hash plus the row's token,
   side, size and price, since a hash may not be unique to a row.

## Questions for the owner

Answered on 2026-11-22: the integration is held (D-167). The questions
are kept for when it is reopened.

1. Does a live account on Polymarket (international) exist, or is one
   intended, given D-139 condition 4? If not, this integration stays
   closed and the live side of Task 022 waits for a venue that is open to
   Mantua.
2. If yes: is public-address-only reading (no API key) approved?
3. Should the note to `hello@polymarket.com` that the 2026-11-05 reading
   recommended also ask about automated reads of the account endpoints?

## Not verified

- How a read-only key is created today, and what it covers.
- Whether the signing address works as `user`.
- Whether the authenticated balance is net of resting orders.
- Whether automatic redemption is on by default.
- Outcome-token decimals.
- Whether one transaction hash can cover several activity rows.
