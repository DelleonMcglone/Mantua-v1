# Polymarket Terms of Use — full-text reading for D-139

**Status: signed off by the owner on 2026-11-05.** The owner answered the question in § 1
"yes", and the position is recorded in `docs/decisions/v2-open-decisions.md` § D-139 as
permitted with the six conditions in § 5. This document is the reading that position rests
on; it authorises nothing by itself, and the proof of concept (roadmap P1.2) is its own task.

**Date:** 2026-11-05 (UTC). **Document read:** the full text of the Polymarket Terms of Use,
`https://polymarket.com/tos`, "Effective as of August 11, 2026", issued by Adventure One QSS,
Inc. (the "Company"; the Terms also name Blockratize Inc. as the developer and licensor of
certain Features). Fetched from the owner's machine at about 01:12 UTC (HTTP 200; 61,035
characters of body text once navigation and footer are stripped) and opened in the owner's
browser to read the section numbers, which the page renders as an ordered list and the HTML
does not carry.

**Linked documents read in full, same session:**

- `https://docs.polymarket.com/api-reference/geoblock` — the Restricted-Jurisdictions list
  that § 4.1 of the Terms incorporates by reference.
- `https://docs.polymarket.com/api-reference/rate-limits` — the published per-endpoint limits.
- `https://docs.polymarket.com/programs/builders/overview` — the builder program that § 4.2
  carves out.
- `https://builders.polymarket.com/code-of-conduct` and `https://institutional.polymarket.com/`
  — the two secondary pages the excerpt-based draft had cited; now read, see § 3.12.

**No separate API, developer or data terms exist.** The Terms do not link one. The
documentation site's footer links back to the same Terms of Use and Privacy Policy; its home,
`api-reference`, `geoblock`, `rate-limits` and builder pages link no other terms; and
`docs.polymarket.com/terms`, `/legal` and `/api-terms` return 404. The Terms are therefore the
whole licence for the Gamma and CLOB endpoints, unless a key-issuance flow shows terms of its
own (not attempted; see § 6).

**How to read this document.** Section numbers are the rendered ones (§ 1 Introduction …
§ 10 General Terms; the table in § 2 lists them). Every quotation is verbatim from the full
text. Nothing is marked "[excerpt]" any more; the three places where the Terms' own
cross-references disagree with the rendered numbering are noted in § 6.

## 1. The question

Does an internal, non-redistributed evaluation ledger, built by calling the documented public
Gamma / CLOB endpoints (not scraping the site), storing `t24` / `t1` quotes in Mantua's own
database to benchmark Mantua's forecaster, fall inside Polymarket's licence?

## 2. The document's structure

| §   | Heading (rendered)                                          | Sub-headings (rendered)                                                                                                                                                          |
| --- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Introduction                                                | — (definitions, the NOTICE, the Restricted-Person paragraphs)                                                                                                                    |
| 2   | The Site and Features                                       | 2.1 Description of the Site and Features; 2.2 Your Acknowledgement Relating to the Site and Information on the Site                                                              |
| 3   | Modifications                                               | 3.1 To The Terms; 3.2 To the Site, any other Interface, or the Features; 3.3 To Limits                                                                                           |
| 4   | Your Responsibilities, Representations & Prohibited Conduct | 4.1 Your Representations; 4.2 Your Responsibilities & Prohibited Conduct; 4.3 Additional Information; 4.4 Your Feedback                                                          |
| 5   | Intellectual Property Rights                                | 5.1 Ownership & License; 5.2 Reciprocal License; 5.3 Third Party Information or Services; 5.4 Indemnification                                                                    |
| 6   | Programs                                                    | —                                                                                                                                                                                |
| 7   | Disclaimers and Limitations of Liability                    | 7.1 Site, Interfaces and Features; 7.2 No Representations or Warranties; 7.3 Limitations of Liability                                                                            |
| 8   | Governing Law and Dispute Resolution                        | 8.1 Governing Law; 8.2 Dispute Resolution                                                                                                                                        |
| 9   | Arbitration Agreement & Class Action Waiver                 | Acceptance; Scope; Binding Nature; Intellectual Property; Separate Agreement & Applicable Law; Good Faith; Waiver of Class Relief; Option and Procedure to Opt-Out; Severability |
| 10  | General Terms                                               | Entire Agreement; No Relationships or Assignments; Waiver; Severability; Remedies; Contact Us                                                                                    |

## 3. The clauses, verbatim

### 3.1 Who is bound, and by what act (§ 1 Introduction)

- "These Terms of Use provide the terms and conditions under which you, whether personally or
  on behalf of an entity ("you" or "your"), are permitted to use, interact with or otherwise
  access the Interfaces or Features provided by Adventure One QSS, Inc. (the "Company," "A1"
  "we," "us," or "our")."
- "NOTICE: PLEASE REVIEW THE TERMS CAREFULLY. BY ACCESSING, INTERACTING WITH OR USING THE
  SITE, ANY FEATURE OR ANY OTHER INTERFACE (INCLUDING BY CONNECTING VIA AN API, LINKING YOUR
  WALLET, OR OTHERWISE CREATING AN IDENTIFIER ON THE SITE), OR YOU AGREE THAT YOU ARE ABLE TO
  ENTER INTO A BINDING AGREEMENT AND, AS SUCH, HAVE READ, UNDERSTOOD, AND AGREE TO BE BOUND BY
  THE TERMS […]"

The API is named as a way of accessing an Interface or Feature. Calling Gamma or the CLOB is
therefore inside the Terms, and the Terms expect it.

### 3.2 The definitions (§ 1 Introduction)

- "These Terms are applicable to (i) all content, informational functionality, and
  information features (the "Content Features") available on Polymarket.com (the "Site") and
  any other site to which the Terms are posted (each, as applicable, an "Interface") and (ii)
  software, including but not limited to the blockchain-based, smart contract protocol (the
  "Protocol") known as Polymarket (hereinafter, the "Platform"), that may be available to
  users by connecting their self-hosted wallets via an Interface, including but not limited to
  the Site (the "Technology Features" and together with the Content Features, the
  "Features")."
- "The Site primarily functions to provide the Content Features — that is, news and
  information about global current events. If you are in a Restricted Jurisdiction (as defined
  below), you are only permitted to use the Content Features on the Site or any other Interface
  and may not use the Site or any other Interface for any other purpose and you may not access
  the Technology Features, including and in particular the Platform."

The word "Data" is defined later, inside the prohibited-conduct list (§ 3.6 below). The API
hosts (`gamma-api.polymarket.com`, `clob.polymarket.com`, `data-api.polymarket.com`) are not
named anywhere in the Terms; the documentation site that describes them posts the Terms in its
footer, which makes the documentation an "Interface" on the definition above.

### 3.3 Restricted Persons (§ 1 Introduction)

- "USE OF THE SITE, PLATFORM OR TECHNOLOGY FEATURES FOR TRADING IS NOT PERMITTED BY PERSONS OR
  ENTITIES WHO RESIDE IN, ARE LOCATED IN, ARE INCORPORATED IN, HAVE A REGISTERED OFFICE IN, OR
  HAVE THEIR PRINCIPAL PLACE OF BUSINESS IN THE UNITED STATES OF AMERICA, […] OR ANY OTHER
  RESTRICTED TERRITORY AS DEFINED BELOW (ANY SUCH PERSON OR ENTITY FROM THESE JURISDICTIONS, A
  "RESTRICTED PERSON")."
- "THERE ARE NO EXCEPTIONS; THEREFORE, IF YOU ARE A RESTRICTED PERSON, THEN DO NOT ATTEMPT TO
  USE THE SITE, PLATFORM OR ANY OF THE TECHNOLOGY FEATURES TO TRADE. USE OF A VIRTUAL PRIVATE
  NETWORK ("VPN") OR ANY SIMILAR TOOL TO ATTEMPT TO OR TO CIRCUMVENT THE RESTRICTIONS SET FORTH
  HEREIN IS STRICTLY PROHIBITED."

Both paragraphs restrict trading. The only clause that restricts a Restricted Person's
non-trading use is the "Content Features only" sentence quoted in § 3.2.

### 3.4 Modifications and Limits (§ 3)

- § 3.1: "We reserve the right, in our sole discretion, to modify the Terms at any time or
  from time to time. […] Any modified Terms will become effective upon posting. […] It is your
  responsibility to check any Interface you use regularly for modifications to the Terms."
- § 3.2: "We may, at our sole discretion, from time to time and with or without prior notice
  to you, modify, suspend or disable (temporarily or permanently) the Site, any other
  Interface, or the Features, in whole or in part, for any reason whatsoever […]"
- § 3.3: "The use of the Site or the Features may be subject to limitations, including
  transaction limits or rate limits (together, "Limits"). The Company reserves the right, in
  its sole and absolute discretion, to change any applicable Limits from time to time, with or
  without notice to you."

### 3.5 Representations (§ 4.1)

- "Of Age and Legal Authority. […] If you are entering into the Terms on behalf of an entity,
  such as the company you work for, you represent to us that you have the legal authority to
  bind such an entity."
- "Restricted Jurisdictions. You acknowledge and agree that you are not permitted to access,
  use or trade with the Contracts on the Platform if you are residing in, a citizen of,
  organized in or located in any jurisdiction identified as a restricted jurisdiction on the
  list published at https://docs.polymarket.com/api-reference/geoblock, which we may update
  from time to time without notice (collectively, the "Restricted Jurisdictions") […]"
- "Applicable Law. Your access to the Site, any other Interface, and Features is not (i)
  prohibited by and does not otherwise violate or assist you to violate any domestic or foreign
  law […]"

### 3.6 Prohibited conduct (§ 4.2) — the eleven bullets that touch the ledger

The list is introduced by "You agree that you will not:" and is bulleted, not numbered. In the
order they appear:

1. "Exploit the Site, any other Interface, or Features for any unauthorized purpose;"
2. "Harvest or otherwise collect information from the Site, any other Interface, or the
   Features for any unauthorized purpose;"
3. "Use the Site, any other Interface, or Features in any manner that could disable,
   overburden, damage, or impair the Site, any other Interface, or Features or interfere with
   any other party's use or enjoyment or the Site, any other Interface, or Features;"
4. "Use the Site, any other Interface, or the Features for or on behalf of any person residing
   in a jurisdiction that we have, in our sole discretion, determined is a jurisdiction where
   the use of the Site, any other Interface, or the Features is prohibited, including all
   Restricted Jurisdictions;"
5. "Reverse engineer, disassemble, or decompile the Interfaces or Features or apply any other
   process or procedure to derive the source code of any software included in the Interfaces
   or Features […]"
6. "Sublicense, sell, or otherwise distribute the Interfaces or Features, or any portion
   thereof;"
7. "Use any data mining tools, robots, crawlers, or similar data gathering and extraction tools
   to scrape or otherwise remove data from the Site, any other Interface, or Features;"
8. "Use any manual process to monitor or copy any of the material on the Site, any other
   Interface, or Features or for any other unauthorized purpose without our prior written
   consent;"
9. "Access or use any data, content, or information contained on our Site, any Interface or
   Features directly or through an API, or any other means, including on-chain, whether in
   raw, derived, aggregated, or anonymized form (the "Data") if you are (i) a non-retail,
   professional entity that engages in capital markets activities (e.g., brokerage, market
   making, proprietary trading, index calculation, or ETF issuance), including but not limited
   to broker-dealers, futures commission merchants, registered investment advisors, hedge
   funds, investment managers, proprietary trading firms, commodity pool operators, financial
   technology companies, banks, clearing houses, and exchanges or an affiliate of any such
   entity (each, a "Capital Market Client"), or (ii) a market data distributor, in each case
   unless otherwise agreed to in writing by us;"
10. "Sell, resell, sublicense, redistribute, or otherwise commercially exploit the Data to any
    Capital Market Client or market data distributor, unless otherwise agreed to in writing by
    us; or"
11. "Otherwise violate the Terms."

Immediately after the list:

- "Notwithstanding anything to the contrary herein, the Company reserves the right to grant
  access to public on-chain infrastructure and the Company's builder program."
- "You acknowledge and agree that in the event that you use the Site, any other Interface, or
  Feature in a potentially prohibited manner, we may investigate and we reserve the right, in
  our sole discretion, to (i) terminate your access to the Site, any other Interface, and/or
  Features, (ii) prohibit you from participating in any reward or incentive programs or product
  launches and (iii) take any other action the Company deems reasonable or necessary […]"

### 3.7 The licence grant (§ 5.1 Ownership & License)

- "The Company, Blockratize or its licensors own all right, title, and interest, including all
  intellectual property rights, in and to the Site, any other Interface, and Features,
  including any related content and technology, unless otherwise indicated. Subject to the
  Terms, the Company hereby grants you a personal, limited, revocable, non-exclusive,
  non-sublicensable, non-transferable license to use, copy, and distribute in connection with
  such use the Site, any other Interface, and Features. This license is solely intended to
  allow you to access, use or otherwise interact with the Site, any other Interface, and
  Features."
- "You acknowledge and agree that you do not receive any other rights to the Site, any other
  Interface, or Features other than those specified in the Terms. Certain Features may be
  provided to you under a separate license, such as the AGPL 3.0, the MIT License, or another
  open source (or other) license […]"

The excerpt-based draft had the grant as "to use" only. The full text grants "use, copy, and
distribute in connection with such use". That changes the storing question (§ 4, item 3).

### 3.8 Reciprocal licence and Content (§ 5.2)

- "By providing any Feedback or providing any information on or through the Site, any other
  Interface, or via the Features (collectively, the "Content"), you hereby grant to us a
  royalty-free, fully paid-up, sublicensable, transferable, perpetual, irrevocable,
  non-exclusive, worldwide license to use, copy, modify, create derivative works of, display,
  perform, publish and distribute, in any form, medium, or manner, any Content […]"

Not engaged: the ledger sends nothing to Polymarket. Noted because it is the only place
"derivative works" appears in the Terms — as a right the user grants, not one the Company
withholds.

### 3.9 Indemnification (§ 5.4), disclaimers and the liability cap (§ 7)

- § 5.4: "You agree to defend, indemnify, and hold harmless us and our licensors […] arising
  out of or relating to: (i) your use of the Interfaces or Features (including any use by your
  customers, users, employees, and other personnel); (ii) breach of the Terms or violation of
  applicable law by you […]"
- § 2.2: "You hereby acknowledge and agree that all information provided as part of the
  Content Features in connection with your access and use of the Site is intended for
  informational purposes only. […] you acknowledge and agree that you are not relying on any of
  the information on the Site or any other Interface for any purpose […]"
- § 7.2: "THE SITE, ANY OTHER INTERFACE, AND FEATURES ARE PROVIDED "AS IS." […]"
- § 7.3: "[…] IN ANY CASE, THE COMPANY'S AGGREGATE LIABILITY UNDER THESE TERMS WILL NOT EXCEED
  $100."

### 3.10 Governing law, dispute resolution, arbitration (§ 8, § 9)

- § 8.1: "These Terms and any action related thereto will be governed by the Panama
  Arbitration Law and the laws of Panama, without regard to its conflict of laws provisions.
  Except as otherwise expressly set forth in Section 8 "Arbitration Agreement and Class Action
  Waiver," the exclusive jurisdiction for all Disputes that you and the Company are not
  required to arbitrate will be the courts located in Panama […]"
- § 8.2: a mandatory written complaint to `hello@polymarket.com` with "Complaint Resolution
  Process" in the subject line, then a sixty-business-day Tolling Period, before any formal
  claim.
- § 9: "Any dispute, claim or controversy arising out of or relating to the Terms, Interfaces
  or Features […] will be determined by arbitration before one arbitrator." Opt-out: "This
  notice must be received by the Company at hello@ polymarket.com no later than thirty (30)
  days after you entered into this Agreement." (sic: the space in the address is in the source.)

### 3.11 Words that do not appear in the Terms

Counted on the full body text: "cache" / "caching" 0; "store" / "storage" / "storing" 0 as a
restriction (the two occurrences of "stor-" are "the server(s) on which the Site […] are
stored" in § 4.2 and "FAILURE TO STORE ANY OF YOUR DATA" in § 7.3); "retain" 0; "machine
learning" 0; "artificial intelligence" 0; "train" / "training" 0; "benchmark" 0;
"non-commercial" 0; "attribution" 0. "Commercial" appears once, in bullet 10 of § 4.2
("commercially exploit the Data to any Capital Market Client or market data distributor").
"Derivative" appears only in § 5.2 (the licence the user grants) and in the trading-risk
sentences of § 4.1. "API" appears twice: in the NOTICE and in bullet 9's Data definition (the geoblock
URL in § 4.1 carries the lower-case `api-reference` path). So the Terms contain no storing, caching, commercial-use, model-training or
benchmarking restriction addressed to a licensee at large.

### 3.12 The linked and secondary documents

- **Geoblock page** (incorporated by § 4.1). Three groups: "OFAC-Sanctioned Jurisdictions
  (Block Completely)" — "Blocked on both the frontend and the API. No new orders, and existing
  positions cannot be closed."; "Regulatory-Restricted Jurisdictions (Close-Only on Frontend
  and API)" — "Users can close existing positions but cannot open new ones, on both the
  frontend and the API." — this group lists "United States US"; and "Regulatory-Restricted
  Jurisdictions (Close-Only on Frontend)" — "Close-only on the Polymarket frontend; the API
  itself is not restricted." The page's own framing: "Orders submitted from blocked regions
  will be rejected." Every restriction on the page is about orders; none is about reading.
- **Rate-limits page.** "The limits on this page are IP-based and enforced using Cloudflare's
  throttling system. When you exceed the limit for any endpoint, requests are throttled
  (delayed/queued) rather than immediately rejected." Gamma: "General 4,000 req / 10s",
  "/events 500 req / 10s", "/markets 300 req / 10s". CLOB market data: "/price 1,500 req /
  10s", "/midpoint 1,500 req / 10s", "/prices-history 1,000 req / 10s". Data API v2:
  "/v2/prices-history 200 req / 10s". None of these endpoints is marked as needing
  authentication.
- **Builder program** (the § 4.2 carve-out). "A builder is a person, group, or organization
  that routes orders from users to Polymarket." The programme is about order routing,
  attribution and gasless execution; it says nothing about data and is not the ledger's
  category.
- **Builders Code of Conduct** (`builders.polymarket.com`). "Respect the limits on our data.
  Our Terms of Use restrict who may access Polymarket data and prohibit reselling or
  redistributing it to capital markets firms or market data distributors without our written
  agreement. If that describes your intended use, contact us before proceeding." This is
  Polymarket's own one-sentence gloss on bullets 9 and 10: the restriction is read as being
  about _who_ accesses and _to whom_ data is resold.
- **Institutional site** (`institutional.polymarket.com`). "All Capital Markets Entities
  looking to consume Polymarket data must do so in consultation with Polymarket and ICE." and
  "This applies to any Polymarket data or content, whether sourced from the API or on-chain,
  and whether in raw, derived, aggregated, or anonymized form. It also applies to the resale,
  sub licensing, or redistribution of this information to any capital market entities." Not a
  contract term; it confirms the data-licensing route and that Intercontinental Exchange is the
  distributor for capital-markets consumers.

## 4. Clause-by-clause reading against the ledger

1. **Is the ledger inside the Terms at all?** Yes. The NOTICE in § 1 names "CONNECTING VIA AN
   API" as an act of acceptance, and bullet 9 of § 4.2 defines "Data" to include data obtained
   "through an API". So the Gamma / CLOB calls are governed by the Terms, and the Terms
   contemplate API access rather than treating it as foreign. The earlier draft's open question
   — whether the API hosts are an "Interface" or "Feature" — matters less than it seemed:
   whichever they are, the NOTICE and the Data definition pull API access in.
2. **Who the Data restriction binds (§ 4.2 bullets 9 and 10).** Both bullets bind only "(i) a
   […] Capital Market Client, or (ii) a market data distributor". A party that is neither may
   "access or use" Data and is only barred from selling or redistributing it _to_ those two
   classes. Polymarket's own Code of Conduct reads it the same way. The decisive question is
   therefore whether Mantua is a Capital Market Client. The definition is "a non-retail,
   professional entity that engages in capital markets activities (e.g., brokerage, market
   making, proprietary trading, index calculation, or ETF issuance)" with an illustrative list
   that includes "financial technology companies" and "exchanges", plus affiliates. Mantua is
   an entity, not a retail individual; it operates prediction-market pools; its agent takes
   positions in those pools with Mantua's own funds. Three of those words — "financial
   technology companies", "exchanges", "proprietary trading" — can be read to cover it, and
   nothing in the Terms says the list is limited to securities or derivatives markets. Whether
   Polymarket would apply the label to a small prediction-market operator is not answerable
   from the text. If Mantua is a Capital Market Client, bullet 9 bars _any_ access to Data,
   internal or not, "unless otherwise agreed to in writing by us", and the ledger is not
   permitted without that writing.
3. **Storing and caching.** No clause restricts a non-Capital-Market-Client from storing what
   it reads (§ 3.11). The licence in § 5.1 expressly includes "copy […] in connection with such
   use". Writing a quote into Mantua's database is a copy made in connection with Mantua's
   use. On the text, storing is inside the grant.
4. **Automated tools (§ 4.2 bullets 7 and 8).** Bullet 7 bars "data mining tools, robots,
   crawlers, or similar data gathering and extraction tools" used "to scrape or otherwise
   remove data from the Site, any other Interface, or Features". A scheduled fetcher is a robot
   and a data gathering tool, and it removes data from a Feature by the plain words. Two things
   cut the other way: the Company publishes per-endpoint rate limits for programmatic callers
   on a site that posts these Terms, and the NOTICE treats "CONNECTING VIA AN API" as an
   ordinary way in; a reading under which every documented API call is prohibited scraping
   would make those publications meaningless. Bullet 8 ("any manual process to monitor or copy
   […] without our prior written consent") is about manual processes and does not reach a
   program. The honest position is that bullet 7 is drafted against site scraping and probably
   does not reach documented API use, but the words do not say so, and only Polymarket or
   counsel can settle it.
5. **"Personal" licence (§ 5.1).** The grant is to "you", which § 1 defines as "you, whether
   personally or on behalf of an entity", and § 4.1 contemplates "entering into the Terms on
   behalf of an entity, such as the company you work for". "Personal" therefore means
   non-transferable to third parties, not "natural persons only". An entity's internal use is
   inside the grant. This closes the earlier draft's fourth open clause.
6. **"Unauthorized purpose" (bullets 1, 2 and 8).** The phrase is not defined. The only
   purpose the licence names is "to access, use or otherwise interact with the Site, any other
   Interface, and Features" (§ 5.1), which a benchmark read is. There is no clause from which
   "benchmarking a forecaster" could be shown to be unauthorised; equally there is no clause
   that authorises it by name. This is a residual risk, not a prohibition.
7. **Commercial use and machine learning.** No clause (§ 3.11). "Commercially exploit" is
   restricted only toward Capital Market Clients and market data distributors (bullet 10). The
   ledger feeds model evaluation, not a product sold to anyone; even if it did, the restriction
   would bite only on sale or redistribution to those two classes.
8. **Redistribution (bullets 6 and 10).** The ledger is internal by design (D-139: never shown
   as executable). But Mantua already publishes derived forecast statistics: `/api/calibration`
   is public, its CSV export exists, and scorecards are committed to `docs/scorecards/`. If
   venue quotes, or statistics that let a reader recover them, appear in any of those, Mantua
   is distributing Data "in […] derived, aggregated, or anonymized form" to the public, which
   includes Capital Market Clients. Bullet 10 does not bar publication as such, only
   redistribution _to_ those classes, but a public page cannot exclude them. The safe design is
   that venue quotes never leave the database except as a comparison statistic about Mantua's
   own forecaster (a Brier gap, a hit rate), never as a price series.
9. **Geography.** Mantua is a United States entity and so a Restricted Person. The Terms bar
   Restricted Persons from trading and from the "Technology Features" (the Platform reached by
   connecting a wallet) and permit them "only […] the Content Features", which are "content,
   informational functionality, and information features". A read-only price quote is content
   and information; it needs no wallet. The geoblock page restricts orders only and says the
   API "itself is not restricted" for the lightest group; for the United States it is
   close-only "on both the frontend and the API", which is a statement about orders. No clause
   bars a Restricted Person from reading. No clause says in terms that it is allowed either;
   the inference rests on the Content-Features sentence and on the geoblock page's silence. The
   VPN clause is not engaged: the ledger would call from Mantua's own hosts under their own
   addresses.
10. **Rate limits (§ 3.3, rate-limits page).** The ledger's volume — one Gamma listing and a
    handful of CLOB reads per NFL game at two checkpoints — is orders of magnitude under the
    published limits, and the enforcement is throttling, not rejection. A compliant client
    respects the throttle and backs off.
11. **Modification and termination (§ 3.1, § 3.2, § 4.2 enforcement paragraph).** The Terms
    can change on posting, and access can be terminated at will. The ledger must be built to
    stop cleanly if access is withdrawn, and the reading here should be re-checked against the
    posted effective date at intervals; recording that date with each observation batch would
    make the re-check mechanical.
12. **Reliance, warranty and liability (§ 2.2, § 7).** The quotes come "AS IS", with a $100
    liability cap and a disclaimer of reliance. For a benchmark this is a data-quality risk,
    not a licensing one: a quote can be wrong or missing, and the ledger must say so rather
    than fill in.
13. **Indemnity, Panama law, arbitration (§ 5.4, § 8, § 9).** If Polymarket took the view that
    the ledger breached the Terms, the exposure is an indemnity claim under Panama law,
    resolved by a sixty-business-day complaint process and then single-arbitrator arbitration.
    The thirty-day arbitration opt-out runs from first acceptance, which for Mantua would be
    the first API call. These clauses do not change whether the ledger is permitted; they set
    what a dispute would look like.

## 5. Position

_Drafted 2026-11-05 as "needs counsel on one question"; the owner resolved that question
themselves the same day and recorded "permitted, with conditions" in D-139. The draft reasoning
is kept as written so the record shows what was open and how it was closed._

**Draft position as presented to the owner: permitted on the text for a party that is not a "Capital Market Client" — but whether Mantua
is one cannot be settled from the text, so the position is: needs counsel (or Polymarket's
written answer) on that single question; with it answered "no", permitted under the conditions
below.**

Why "permitted" is now the reading rather than merely plausible: the full text closes three of
the four clauses the excerpt-based draft left open. The licence grants "use, copy, and
distribute in connection with such use", so storing is a licensed copy (item 3). "Personal"
does not exclude an entity (item 5). There is no storing, caching, commercial-use, training or
benchmarking restriction anywhere in the Terms for a licensee at large (§ 3.11, items 3, 7).
The API is a contemplated access route with published limits (items 1, 10). The data
restriction binds two classes of entity and the Company's own Code of Conduct reads it that
way (item 2).

Why it is not "permitted" outright: the fourth open clause survived the full text and got
sharper. "Capital Market Client" is defined by example, the examples include "financial
technology companies" and "exchanges", and Mantua operates a market and trades its own pools.
If that label applies, bullet 9 bars all access to Data without a written agreement, and
nothing internal about the ledger helps. Bullet 7 (robots and extraction tools) is a second,
smaller uncertainty: it is almost certainly aimed at scraping the Site, but its words reach a
scheduled API client, and only Polymarket or counsel can confirm the narrow reading.

**Two ways to resolve it, either of which the owner can choose:**

- **Ask Polymarket in writing.** The Terms' own mechanism is "unless otherwise agreed to in
  writing by us" (bullets 9 and 10) and "without our prior written consent" (bullet 8); the
  Code of Conduct says "If that describes your intended use, contact us before proceeding."
  A short note to `hello@polymarket.com` describing the ledger (internal, read-only, two quotes
  per NFL game, no redistribution, used to benchmark Mantua's own forecaster) and asking whether
  Mantua is treated as a Capital Market Client would settle both uncertainties at once. A
  written "yes, fine" is the strongest footing the ledger could have.
- **Counsel's reading** of bullet 9's definition against Mantua's facts, if the owner would
  rather not ask.

**Conditions, now binding under the owner's position:**

1. Documented Gamma / CLOB endpoints only; no site scraping; a named, honest `User-Agent`;
   back off on throttling; no API key unless its issuance terms are read first.
2. Internal use only. Venue quotes never appear in `/api/calibration`, its CSV, committed
   scorecards or any public surface as a price or probability series; only comparison
   statistics about Mantua's own forecaster may be derived from them.
3. No sale, sublicence or redistribution of the quotes to anyone; no sharing with any
   counterparty that is a Capital Market Client or market data distributor.
4. Read-only, no wallet, no orders; nothing that touches the Technology Features from a
   Restricted Jurisdiction.
5. Each observation batch records the Terms' posted effective date; the reading here is
   repeated when that date changes.
6. The ledger stops cleanly, and the stored quotes are quarantined, if Polymarket withdraws
   access or objects.

**Owner's sign-off, 2026-11-05.** The owner answered the § 1 question "yes": the ledger falls
inside the licence. D-139 records the position as permitted with the six conditions above. The
owner resolved the Capital Market Client question on their own reading; no written answer from
Polymarket and no counsel opinion were obtained. The two ways to resolve it listed above
remain available as a stronger footing. No venue quote enters the repository or the database
until the proof of concept (P1.2) is designed and approved as its own task.

## 6. Could not verify

- **Whether Mantua is a "Capital Market Client"** on Polymarket's reading of bullet 9. The
  text defines the class by example; no FAQ, help article or docs page read here applies it to
  prediction-market operators.
- **Whether bullet 7 reaches documented API calls.** No carve-out for the documented API
  exists in the Terms; the rate-limits page is the only evidence that programmatic access is
  intended, and the documentation is not the contract.
- **Terms shown at key issuance.** CLOB API keys are created with a wallet signature; that
  flow was not run and may present terms of its own. The ledger needs no key for the endpoints
  it would use, so this gap matters only if a key is ever created.
- **Section numbering.** The HTML carries no numbers; the rendered page numbers the sections
  1–10 as tabled in § 2. The Terms' own cross-references disagree: § 8.1 refers to "Section 8
  'Arbitration Agreement and Class Action Waiver'", which renders as § 9, and § 3.2 lists
  "Sections 5, 7,8, 9 and10" as surviving. The rendered numbers are used throughout this
  document; a reader of a differently rendered copy should match headings, not numbers.
- **The Polymarket US entity.** The footer states that "Polymarket US is operated by QCX LLC
  d/b/a Polymarket US, a CFTC-regulated Designated Contract Market" under separate terms. Those
  terms were not read; the ledger would read the international platform's endpoints, which
  these Terms govern. Whether a US entity reading the international platform's data raises a
  question under the US entity's rules is outside the text read here.
- **Translations.** The Terms are published in seventeen languages; only the English text was
  read, and the Terms do not say which language controls.
- **The Privacy Policy** (`polymarket.com/privacy`), incorporated into the Terms, was not
  read; it governs personal data and should not bear on market quotes.
