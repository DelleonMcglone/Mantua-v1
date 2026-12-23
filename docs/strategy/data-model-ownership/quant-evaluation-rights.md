# NFL benchmark evaluation rights · 2026-12-23

This review covers fresh internal NFL moneyline research under D-195. It compares the public terms with the decisions and agreements available in the repository. An account-specific agreement may change the answer. No provider was contacted and no account, paid feed, market data or private contract was accessed. Review the applicable terms again at registration and whenever the plan or licence changes.

## The Odds API · consensus authorized

The [Terms and Conditions](https://the-odds-api.com/terms-and-conditions.html), updated 31 August 2026, under Restrictions allow analytical research, calculation of derived values, statistical and machine learning training, and indefinite storage. The internal comparison of forecasts with de-vigged NFL consensus falls within those permissions. The conclusion about evaluation follows from the stated analytics and model uses. The terms prohibit offering the raw data as a standalone product. They also prohibit making the feed the main product sold or redistributed.

D-152 records the paid NFL use. The review covers that source and purpose only. It grants no extra league coverage, redistribution, transfer, external AI processing or release of quarantined examples. Provider permission to retain indefinitely imposes no obligation to do so. The internal window below applies only to new NFL research records. Check the subscribed plan still covers the proposed data before collection.

## Sportradar NFL · consent unverified

The [US developer master terms](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions), updated 13 November 2026, distinguish noncommercial trial evaluation (§1.14) from paid service (§2). Section 2.1 requires advance written consent for prediction-market, trading and related financial uses, including associated outputs. Sections 2.2–2.3 limit the ordinary paid licence to authorized properties and impose additional restrictions on derivative and internal products. Trial testing does not establish permission for this project.

[D-185 and D-191](../../decisions/v2-open-decisions.md) record a signed paid agreement, prior storage, display and training decisions, and a pending review. Those decisions do not show the operative order form or consent. The public terms alone do not establish which negotiated provisions govern Mantua. Obtain the executed NFL order form, incorporated terms, amendments and written consent covering prediction-market research, internal model scoring, derived metrics, retention and deletion at termination. Verify covered properties, subscription period and third-party restrictions. Until reviewed, deny use for this study. Existing operational grants have not been expanded or revoked. Check current prediction-market uses against the signed agreement separately.

## Kalshi · prohibited under standard terms

[API documentation](https://docs.kalshi.com/welcome) links to the [Developer Agreement v1.1](https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf). Sections 3 and 3.1 restrict API use to the member's own trading and exclude unrelated collection, caching, aggregation and storage. A commercial research archive, depth replay or hypothetical benchmark fill does not qualify. The [website data terms](https://kalshi-public-docs.s3.amazonaws.com/kalshi-data-terms-of-service.pdf), sections I–II, also restrict commercial and software uses. Website access is not an alternative permission.

D-164 requires written authorization. No applicable exception was found. Obtain a separate licence expressly allowing Mantua's automated research collection, historical order-book storage, derived execution metrics, internal evaluation and retention before changing the denial. D-182's internal paper-fill decision cannot supply provider consent. Review existing display and simulation paths separately. This change does not enable or reconfigure them.

## Evidence and enforcement

The scoped review in `server/src/lib/data-sources/rights-registry.ts` is keyed by source, NFL and benchmark role. Review dates, terms and the decision basis are included in the rights report. `server/src/lib/experiments/prospective-plan.ts` reads that scoped record separately from broader permissions and internal retention policy. An absent scope confers no rights. Existing controls for training, assistant evaluation and outbound inference remain independent.

Run `node --import tsx src/scripts/prospective-preflight.ts` and `node --import tsx src/scripts/specialist-preflight.ts prospective` from server. Both should exit 2 while the study remains blocked. The protocol also requires independent review, a registered fresh cohort and a frozen collection window. Specialist inputs need their own rights mapping. No replacement feed or reduced study has been approved.

## Internal retention decision · 2026-12-23

The owner requested an internal window. The durations below are engineering choices within the provider's published allowance. They do not extend earlier obligations. Apply to new, authorized NFL research only.

| Record                                                     | Maximum age from original receipt | Rationale                                                                   |
| ---------------------------------------------------------- | --------------------------------: | --------------------------------------------------------------------------- |
| Raw The Odds API response and temporary copies             |                           30 days | Short reconciliation period for parsing, mapping and reproducibility checks |
| Minimal decision or closing consensus, time and provenance |                        2,282 days | Six years including up to two leap days plus 90 days for independent review |

Use fixed 24-hour days in UTC. For derived data use the earliest original receipt among contributing inputs. An earlier applicable deadline wins. Never reset the clock on export, replay, backup restoration or recomputation. Treat the deadline as exclusive. Exclude expired records and missing or inconsistent receipt metadata. Preserve the scheduled denominator. Do not retain raw payloads in the consensus record.

The cap for raw records is policy and deadline calculation only. Before enabling collection, the recorder must persist original receipts and earlier deadlines, and enforce disposal across raw stores, caches, exports and restored copies. No existing database or backup was changed. Benchmark expiry checks do not physically delete records.

## Signed-in Marketplace review · 2026-12-23

The account index returned to the owner-supplied account. Its application list showed only Development. The subscription filter defaulted to Active, with zero results. Selecting All, covering Active, Deactivated and Expired, also showed zero subscriptions. Application Details and account navigation exposed no executed NFL order form, subscription documents, amendment or written consent. The terms link led to the public [developer terms](https://developer.sportradar.com/terms-and-conditions). No account identifiers or keys are included here.

D-185 remains an owner attestation of a signed paid agreement. This account view cannot establish whether the agreement exists under another organization or was executed outside Marketplace. No finding of cancellation or expiry follows. The public terms do not verify customer-specific rights. Keep NFL results evaluation, derivatives and retention unverified. No operational permission was changed.

To complete review, obtain the executed NFL order form with subscription dates and covered properties, incorporated terms, amendments and any written consent for prediction-market use. Reconcile them with sections 2.1–2.3 and document the governing language for internal scoring, derivative metrics, retention and post-termination deletion before reassessing. Store only evidence references and decisions in the repository.

## Development trials · 2026-12-23

After the earlier empty account check, the owner requested trial activation. The signed-in Development application now lists 17 trial subscriptions, each with 1,000 requests and one request per second. The displayed dates are December 23, 2026 through January 22, 2027. These are new trial entitlements. They do not resolve the separate paid agreement review.

[Master terms](https://developer.sportradar.com/terms-and-conditions) §§1.14, 3.1–3.3 and 4.1 limit free access to internal noncommercial evaluation of whether to subscribe. Keep the results private. Do not publish service performance, retain responses, redistribute data, train or score models, send inputs to external inference, simulate trades, settle markets or feed production. No trial identifier is an alias for a paid source.

| Marketplace products                                                                    | Internal product check                                                      | Limitation                                                                      |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| NFL, NCAAFB, NBA, WNBA, NCAAMB, NCAAWB, MLB, NHL                                        | Check the structure of league hierarchies for possible integration planning | A hierarchy does not verify rights to results or histories                      |
| Soccer, Global American Football, Global Baseball, Global Basketball, Global Ice Hockey | Check competition catalog availability                                      | A listing does not establish completeness or independent corroboration          |
| Odds Comparison Regular, Prematch, Player Props, Futures                                | Check the sports catalog for each package                                   | No prices, historical snapshots, fees, order books or executable depth assessed |

The 17 product names, trial-only paths and individual documentation links are in `server/src/lib/data-sources/rights-registry.ts`. The Regular package uses the [documented v1 trial code](https://developer.sportradar.com/odds/v1/reference/oc-regular-sports). The other products use trial paths. Availability in the portal remains distinct from an authenticated API response.

From server, `node --import tsx src/scripts/trial-review.ts` prints only the local inventory. For authorized internal evaluation, `--check-access` requires the separate Development credential in `SPORTRADAR_TRIAL_API_KEY`. Never substitute a production key. The command issues at most one read per listed product per invocation, spaces requests by at least 1.1 seconds and stops on access denial, rate limiting or expiry. It does not retry, follow redirects, store responses or report sports data. Limit use manually against remaining quotas. Recheck current entitlement before running. Stop at 00:00 UTC on January 22 because the dashboard does not supply a precise expiry instant. Do not infer renewal.

**Authenticated check, 2026-12-23.** One `--check-access` run returned `recognized` for all 17 products (17 requests, no response stored). The credential used is the one the owner saved at line 81 of the local `server/.env` under `SPORTRADAR_API_KEY`; the dedicated `SPORTRADAR_TRIAL_API_KEY` variable is not set there. Its recognition by every trial product identifies it as the Development key. This confirms entitlement only. Evaluation, derivative, retention and prediction-market rights for Sportradar remain unverified, and the restrictions above are unchanged.
