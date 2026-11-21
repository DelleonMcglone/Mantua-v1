# Polymarket US terms reading — data access for Task 012 (2026-11-21)

**Question.** Does Polymarket US permit Mantua to read its NFL market data,
store book snapshots and top-of-book changes, and use them for internal
benchmarking and an operator-only cross-venue view (Task 012)?

**Answer.**

- **Not under its public App Terms.** They limit market data to one's own
  trading and bar bulk downloads, derived commercial works and AI/ML use.
- **Polymarket US publishes a separate, contract-based route for exactly
  this use:** a Market Data Agreement for read-only data consumers,
  requested from `data@polymarket.us`. That agreement is not public and
  was not read.
- Polymarket US therefore stays out of Task 012 until the owner obtains
  and accepts that agreement.

**Method.**

- `polymarket.us/tos` embeds a published Google Doc, read in full through
  the document's published URL. The page itself renders the text
  client-side.
- The developer docs index (`docs.polymarket.us/llms.txt`) was searched
  for any separate API or data terms.
- Pages read: the Data Guide overview, Data Guide onboarding, partner
  "End-User Legal Agreements" and rate limits.
- Quotes are kept short; the rest is paraphrase. Section numbers are the
  document's own.

## 1. The document

- **Title:** "Polymarket App — Terms & Conditions (ISV Front End)",
  effective **2026-10-23**.
- **Provider:** QC Tech LLC d/b/a Polymarket App, an affiliate of QCX LLC
  (the DCM, "Polymarket US") and QC Clearing LLC (the DCO).
- **Scope:** "the Polymarket App, including related websites, portals,
  and APIs".
  - So the public gateway (`gateway.polymarket.us`) is inside it.
  - Using or accessing the App is acceptance (§ 1).
- **Incorporated:** the Rulebooks and the Participant Agreement. They
  control on exchange and clearing matters (§ 2).

## 2. The clauses that decide the question

| §    | Paraphrase                                                                                                                                                                                                                                    | Effect on Task 012                                                                       |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 3    | Access requires being legally permitted to access a DCM, accepting the Participant Agreement, and KYC / AML screening.                                                                                                                        | The licence presumes a KYC'd participant; Mantua is not one.                             |
| 4    | The licence to use the App is solely to access Polymarket US's products "for your own trading on the DCM" and account administration.                                                                                                         | Benchmarking and an analytics view are not "own trading".                                |
| 5    | Market data is for personal, non-commercial use in connection with your trading. Redistribution, resale, scraping, **bulk downloads** and **commercialization of derived works** are barred without an express licence from the rightsholder. | Continuous storage is a bulk download; a cross-venue view is a derived work. **Barred.** |
| 7(c) | No bots or automation except through authorized APIs.                                                                                                                                                                                         | A documented API is "authorized"; not the blocker by itself.                             |
| 7(i) | No use of the App or **any data** to train, fine-tune or improve any AI or ML model, tool, agent or platform.                                                                                                                                 | Bars feeding the data to Mantua's models or agent.                                       |
| 19   | No reproducing, distributing, displaying or exploiting App content, except as expressly permitted in writing.                                                                                                                                 | Bars any display, public or not, without written permission.                             |
| 26   | Changes take effect on posting.                                                                                                                                                                                                               | A future reading must record the effective date.                                         |

## 3. The route the Terms point to

§ 5's "unless you have received an express license from the applicable
rightsholder" has a concrete counterpart in the developer docs:

- **Data Guide overview** (`docs.polymarket.us/data-guide/overview`).
  - Written for read-only market data consumption with no trading.
  - Its audience includes "Research teams" and "Analytics platforms
    displaying market information".
  - It offers BBO, L2 order book, instruments and market statistics by
    REST, plus a **gRPC market-data stream**.
- **Onboarding** (`docs.polymarket.us/data-guide/onboarding`).
  1. Generate RSA key pairs per environment.
  2. Ask `data@polymarket.us` for the **Market Data Agreement**.
  3. Return it with the public keys.
  4. Receive Client ID credentials with read-only scopes
     `read:marketdata`, `read:l2marketdata`, `read:instruments`.
- **Partner legal set.** The five-document end-user set (Participant
  Agreement, two Rulebooks, Risk Disclosure, Privacy Policy) governs
  _trading_ users. It is not the data route.

So the read-only data path is a signed agreement with credentials, not
the public gateway.

- **Read-only only.** The credentials carry read-only scopes; no trading
  scope, no wallet, no order.
- **Within the brief.** Keys come from env vars, which the brief allows.

## 4. Position

- **Public gateway: not usable for Task 012.**
  - §§ 4, 5, 7(i) and 19 bar storage, benchmarking, display and ML use for
    a non-participant without an express licence.
  - Unlike Polymarket international's Terms, which carry no storing,
    benchmarking or training restriction (2026-11-05 reading).
- **Market Data Agreement: the only route.** It is designed for this use
  case.
- **Not yet decidable.** Whether that agreement permits internal storage,
  benchmarking, an operator-only view and (if ever wanted) a public view
  depends on its text, which is sent on request.
  - The owner requests it from `data@polymarket.us`.
  - The agent sends no message.
  - Its terms are read before any code.
- **If acceptable, Polymarket US becomes a strong second venue.**
  - A US-regulated DCM.
  - Official read-only scopes.
  - L2 depth and a supported stream.
  - Its adapter needs a gRPC client: a new dependency, to be
    health-checked and pinned at that time.

## 5. Note on the research calls

On 2026-11-21 the research made a handful of unauthenticated reads of
`gateway.polymarket.us` (events, one book, one price history) to measure
coverage before these Terms were read. § 1 makes access acceptance.

- Nothing from those reads was stored in the repository or any database.
  No further call is made.
- Recorded here so the record is complete.

## 6. Could not verify

- The Market Data Agreement's text, fees, and storage or display terms.
- Whether the gRPC stream carries sequence numbers. The docs page was not
  read in detail.
- How the Rulebooks treat market-data rights. Not read; they govern
  trading participants.
