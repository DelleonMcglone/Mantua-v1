# Mantua's own markets on Arc — NFL market data (Task 012 venue research)

Read 2026-11-21 from the repository only: `docs/tasks/launch-gate.md`,
`server/src/lib/sports/market-pool.ts` and the Arc deployment record. The
chain was **not** queried, and no database was read.

**Verdict for Task 012: no adapter until markets open.** The interface
should leave room for one.

## Coverage and status

- The Dynamic Market hook stack, the market periphery and the settlement
  layer are deployed on Arc Mainnet (chain 5042) and registered in the
  server (launch gate G-011).
- **Markets are held closed.** `MARKET_SIGNER_PRIVATE_KEY` is left unset
  in production until G-017 (staging drill, dogfood, funded run) and
  G-018. Both are 🟡 in `docs/tasks/launch-gate.md`.
- So no NFL game contract is trading on Mantua today. This was taken from
  the docs and not checked on-chain.

## Data shape

Each market is a YES/USDC Uniswap v4 pool behind the Dynamic Market
hook. It is an AMM: **there is no order book.**

- **Price.** Read from the pool's `sqrtPriceX96`. `market-pool.ts` owns
  the ordering trap: currencies are sorted by address, so YES can be
  token1.
- **Depth and executable price.** The pool's quoter is the source of
  truth, at a given size. A "book" for the cross-venue view would be a
  synthetic ladder of quoter calls at fixed sizes. Its fee is dynamic (set
  by the hook) and is part of the fill, so the ladder must say whether a
  fee is included.
- **Timestamps.** There are no venue timestamps or sequence numbers. The
  block number and block time stand in.
- **Status.** The hook freezes trading in play and at FINAL (D-103,
  task 047). The registry keeper writes state on the live-sync tick.

## Terms and regions

- These are Mantua's own data, so no third-party data terms apply.
- Eligibility is attestation-only (L-004, D-122). Reading chain state has
  no restriction.

## What Task 012 should do now

- Keep the adapter interface general enough for an AMM venue: a "book"
  may be derived, sequence numbers may be absent, and the executable price
  may come from a quote call rather than a book walk.
- Build the adapter when the first market opens, as its own small task.
