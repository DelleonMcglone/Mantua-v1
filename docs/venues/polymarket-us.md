# Polymarket US (QCX LLC) — NFL market data (Task 012 venue research)

Read 2026-11-21 from `docs.polymarket.us`, the App Terms (read in full;
see `docs/audits/2026-11-21-polymarket-us-terms-reading.md`) and a few
unauthenticated reads made before those Terms were read.

Polymarket US is QCX LLC d/b/a Polymarket US, a CFTC-regulated Designated
Contract Market. Its clearing house is QC Clearing LLC. It operates under
terms separate from the international platform's.

**Verdict for Task 012: not until the owner obtains and accepts
Polymarket US's Market Data Agreement.**

- The public App Terms bar our use.
- Polymarket US offers a read-only data route built for analytics
  platforms. It runs on a signed agreement and credentials, and its text
  is sent on request.

## NFL coverage

- `/v2/leagues/nfl/events` listed 29 games on 2026-11-21.
- One game (`nfl-mia-buf-2026-11-22`) carried 643 markets: winner,
  spreads, totals, halves, quarters and player props.
- **Resolution wording:**
  - a tie settles at $0.50;
  - a game rescheduled more than two days out settles at the last fair
    market price.
- Both of these are mapping flags.

## Market-data API

There are two routes.

| Route                                  | Access                                                                                                                                         | Data                                                                    | Usable for Task 012                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------- |
| Public gateway `gateway.polymarket.us` | No key. Retail WS `wss://api.polymarket.us/v1/ws/markets` needs a KYC'd key.                                                                   | Markets, events, `/v1/markets/{slug}/book`, `/bbo`, `/v1/price-history` | **No.** App Terms §§ 4, 5, 7(i), 19.   |
| Data Guide (read-only data consumers)  | Market Data Agreement via `data@polymarket.us`, RSA key pair, Client ID with scopes `read:marketdata`, `read:l2marketdata`, `read:instruments` | BBO, L2 book, instruments, OHLC / last / volume / OI; **gRPC stream**   | **Possibly**, on the agreement's text. |

## Order book depth

- The Data Guide offers L2 depth (`/v1/orderbook/{symbol}`) and streamed
  L2 changes.
- Depth limits were not measured.

## Historical data

- Public price history runs from 1 H to ALL, with custom ranges of about
  24 h.
- Market statistics include OHLC.
- No historical book was found.

## Rate limits

- The public Retail API allows 25 requests per second per IP, plus
  per-endpoint exceptions.
- The public data endpoints were measured at 20 requests per second.
- Data Guide limits are not published.

## Terms for data access and storage

**App Terms, effective 2026-10-23.** They cover "related websites,
portals, and APIs"; using the App is acceptance.

- The licence is for "your own trading on the DCM" (§ 4).
- Market data is personal and non-commercial, for your trading. Bulk
  downloads and commercialization of derived works are barred without an
  express licence (§ 5).
- No AI or ML use of any data (§ 7(i)).
- No display or distribution without written permission (§ 19).

The Market Data Agreement is that express licence route. Its terms are
unread.

## Regional restrictions

- A US DCM. Its participants are KYC'd and must be legally able to access
  a DCM.
- No use under US sanctions or from embargoed jurisdictions (§ 25).
- The Data Guide route's eligibility is set by the agreement.

## Path to support

1. The owner asks `data@polymarket.us` for the Market Data Agreement. The
   agent sends nothing.
2. The agreement is read like the 2026-11-05 Polymarket reading. Does it
   permit internal storage, benchmarking, an operator-only view and,
   separately, any public view?
3. If yes:
   - an adapter on the read-only scopes, with keys from env vars;
   - a gRPC client, a new dependency to be health-checked and pinned
     then;
   - the same model and mapping as Polymarket international.
