# Polymarket Terms of Use — draft reading for D-139

**Status: DRAFT for the owner's sign-off.** The owner records the final position in
`docs/decisions/v2-open-decisions.md` § D-139. Nothing here authorises a fetch, a store, or a
line of code.

**Date:** 2026-11-05. **Document read:** Polymarket Terms of Use, `https://polymarket.com/tos`,
stated effective 2026-08-11, issued by Adventure One QSS, Inc. (the "Company").

**Method and its limit.** Every Polymarket host (`polymarket.com`, `docs.polymarket.com`,
`help.polymarket.com`, `builders.polymarket.com`, `institutional.polymarket.com`) and the
`web.archive.org` mirror were denied by the research environment's network policy on
2026-11-05, so the full Terms were **not** read. What follows is built from search-engine
excerpts of those pages. Each quotation below is marked **[excerpt]**: the words are as the
search index returned them, but the surrounding sentence, the section number, and any
qualifying proviso could not be seen. Nothing marked **[paraphrase]** is a quotation. Section
numbers are left as "§ not captured" for the owner to fill in when reading the full text. This
is one step past the 2026-11-04 audit (which saw fewer excerpts), not a substitute for the
reading D-139 asks for.

## 1. The question

Does an internal, non-redistributed evaluation ledger, built by calling the documented public
Gamma / CLOB endpoints (not scraping the site), storing `t24` / `t1` quotes in Mantua's own
database to benchmark Mantua's forecaster, fall inside Polymarket's licence?

## 2. Clauses, as far as they could be seen

### 2.1 Parties and effective date (§ not captured)

- **[excerpt]** The Terms are "effective as of August 11, 2026" and are issued by "Adventure
  One QSS, Inc." (the "Company"). Secondary sources describe the company as organised under
  the laws of Panama; the governing-law and arbitration clause was not seen (a Law360 headline
  reports an arbitration provision; wording unverified).

### 2.2 Licence grant (§ not captured)

- **[excerpt]** "Subject to the Terms, the Company hereby grants you a personal, limited,
  revocable, non-exclusive, non-sublicensable, non-transferable license"
- **[excerpt]** "This license is solely intended to allow you to access, use or otherwise
  interact with the Site, any other Interface, and Features."
- **[paraphrase]** Users receive no other rights beyond those the Terms specify.

### 2.3 Definitions seen (§ not captured)

- **[excerpt]** "Interface": covers "all content, informational functionality, and
  information features available on Polymarket.com" and any other site where the Terms are
  posted. A separate "Platform" term covers the blockchain-based protocol.
- **Not seen:** the definitions of "Features", "Data", "Site", "API". Whether the Gamma, CLOB
  and Data API hosts are an "Interface", a "Feature", or outside both could not be determined.

### 2.4 Prohibited conduct: automated tools (§ not captured)

- **[excerpt]** "Use any data mining tools, robots, crawlers, or similar data gathering and
  extraction tools to scrape or otherwise remove data from the Site, any other Interface, or
  Features"
- **[excerpt]** On violation the Company may "terminate your access to the Site, any other
  Interface, and/or Features".
- **Not seen:** any carve-out for the documented APIs; any wording on "copy", "cache",
  "store", "commercial use", "machine learning" or "artificial intelligence". Those words did
  not appear in any returned excerpt; absence from excerpts is not absence from the Terms.

### 2.5 Data-access restriction (§ not captured)

- **[excerpt]** The restriction names "non-retail, professional entities that engage in
  capital markets activities", defined as a "Capital Market Client", with an illustrative
  list introduced by "including but not limited to" — broker-dealers, futures commission
  merchants, hedge funds, banks, clearing houses, exchanges, and their affiliates
  **[paraphrase of the list]** — and, separately, "market data distributors".
- **[paraphrase]** Access to Data by either group, and reselling or redistributing Data to
  either group, is barred "unless otherwise agreed to in writing by us" **[excerpt]**; the
  restriction reaches data in raw, derived, aggregated or anonymised form, including on-chain
  data.
- **[excerpt, Builders Code of Conduct]** The Terms "restrict who may access Polymarket data
  and prohibit reselling or redistributing it to capital markets firms or market data
  distributors without our written agreement".
- **[single excerpt, institutional site, unconfirmed]** "Capital Markets Entities looking to
  consume Polymarket data must do so in consultation with Polymarket and ICE."
- **Not seen:** the definition of "Data" itself; the definition of "market data distributor";
  whether any retention or use limit applies to parties who are _not_ Capital Market Clients.

### 2.6 API documentation (`docs.polymarket.com`, separate from the Terms)

- **[paraphrase]** Market-discovery data is public and needs no authentication. Rate limits
  are documented (Gamma general 4 000 req / 10 s, `/markets` 300, `/events` 500; CLOB general
  9 000 req / 10 s) and enforced by throttling, not rejection.
- **[paraphrase]** The geoblock page describes an IP check served from `polymarket.com` and
  says orders from restricted regions (United States listed as blocked) are rejected. It does
  not say whether read-only endpoints are gated; secondary sources say markets and public
  data can be viewed from the US. No separate API terms, developer terms or data terms page
  was found linked from the docs.

## 3. Clause-by-clause reading against the ledger

1. **Who the data restriction binds (2.5).** On the excerpts, the restriction is on _access
   by_ Capital Market Clients and market data distributors, and on _redistribution to_ them.
   It is not, on its face, a limit on an individual or a non-capital-markets project storing
   quotes for its own benchmarking. This corrects the 2026-11-04 audit's reading that the
   licence is "aimed at" those entities. Two things keep it open: Mantua operates a
   prediction-market protocol, and the illustrative list includes "exchanges"; and the full
   definition, with any affiliate language, was not seen.
2. **Storing and caching.** No excerpt restricts storing or caching for non-restricted
   parties. The words were not found; they may still be in the full text.
3. **Automated tools (2.4).** The clause reaches "robots" and "similar data gathering and
   extraction tools" that "remove data from the Site, any other Interface, or Features". A
   scheduled fetcher calling documented endpoints is an automated tool. Whether the API hosts
   are an "Interface" or "Feature", and whether use of a documented, unauthenticated API is
   "scraping or otherwise removing data", is the clause this reading cannot settle. The
   existence of public rate-limit documentation implies programmatic use is expected, but the
   docs are not the Terms.
4. **"Personal" licence (2.2).** The grant is "personal". Mantua is a project and a company,
   not a person; the ledger serves a product, not a user's own interaction with the site. The
   excerpts do not say whether "personal" excludes an entity's internal use.
5. **Commercial use and machine learning.** No excerpt addresses either. The ledger feeds a
   forecaster benchmark, which is a model-evaluation use; if the Terms do restrict machine
   learning or commercial use, the ledger would be inside that restriction.
6. **Redistribution.** The ledger is internal and never shown as executable (D-139). No
   redistribution is planned, so the clearest prohibition seen (2.5) is not engaged by design.
7. **Geography (2.6).** Reading access from a US host is not shown to be prohibited, but it
   is not shown to be permitted either; the geoblock page addresses orders.

## 4. Draft position

**Needs counsel, or the owner's reading of the full text — not determinable from excerpts.**

The excerpts make "permitted" plausible: the only data-specific restriction seen is addressed
to capital-markets firms and distributors, and no storing, caching, commercial-use or
machine-learning limit surfaced. They do not make it establishable, because the four clauses
that would decide it were not seen in full: the "Data" and "Interface" / "Features"
definitions (does the API fall under the automated-tools clause?), the full Capital Market
Client definition (is a prediction-market protocol an "exchange" or affiliate?), the scope of
"personal", and any proviso near the licence grant. The ledger stays unbuilt and empty until
the owner, reading the full text, confirms all of:

1. The automated-tools clause does not reach use of the documented Gamma / CLOB endpoints, or
   the API documentation grants that use.
2. Mantua is not a "Capital Market Client" or affiliate as defined, and will not redistribute
   Data to one.
3. No clause restricts storing, caching, commercial use, or model evaluation for parties
   outside 2.5.
4. The "personal" licence does not exclude an entity's internal, non-redistributed use.

If any of the four fails, the position is "not permitted without written agreement", and the
contact is the data-licensing route the institutional site describes.

## 5. Could not verify

- The full text of `https://polymarket.com/tos`: host denied; no archived copy reachable.
  Section numbers for every clause above.
- The definitions of "Data", "Features", "Site", "API", "market data distributor"; the
  complete "Capital Market Client" definition and any affiliate wording.
- Any clause on copying, caching, storing, commercial use, derivative works, reverse
  engineering, machine learning or AI training (not found in excerpts).
- Governing law and dispute-resolution wording.
- `https://builders.polymarket.com/code-of-conduct`, `https://institutional.polymarket.com/`,
  `https://help.polymarket.com/en/articles/13364163-geographic-restrictions`,
  `https://docs.polymarket.com/` (rate-limit and geoblock pages): all seen only as excerpts.
- Whether a separate API / developer / data terms document exists; none was found linked.
