# Mantua.AI | Age Gating and US Geofencing

Founder's specification, received 2026-12-23. Kept here as written; the build status is in `age-gating-phases-1-3.md`.

## 1. Objective

Implement mandatory eligibility controls for the sports prediction market. This is an implementation specification, not authorization to activate live trading or a legal determination.

## 2. Age gating: self-attestation by default

### 2.1 Design decision

Adopt the low-friction age self-attestation model associated with Polymarket International as a design benchmark for standard onboarding and live trading. This is Mantua's preferred product approach, not a finding that it is sufficient under US law or a claim of equivalent regulatory authorization. Counsel must explicitly approve its use for each relevant access tier and jurisdiction before activation.

### 2.2 Onboarding and eligibility stages

1. Account creation: require an affirmative declaration that the user is at least 18 years old, acceptance of current Terms of Service and acknowledgment of the Privacy Policy. Both confirmations must be unchecked by default. Reject registration when the user declines the age declaration or discloses that they are underage.
2. Research and simulation: permit self-attested adults to use authenticated research, analysis and isolated paper trading where legally permitted and approved. Public informational access is governed separately.
3. Live trading: require a valid age attestation, an approved physical jurisdiction, fresh geolocation evidence and any additional verification specifically required by the applicable legal policy. Do not mandate date of birth collection, KYC, government ID, or a third-party identity verification integration by default.
4. Live execution: authorize real USDC trading and delegated agent execution only when all applicable gates pass, and recheck before execution. No new live exposure while a required check is pending, failed, expired or unavailable.

### 2.3 Core requirements

- Require users to be at least 18 years old to register or access authenticated trading features. Where a higher legal minimum applies, require explicit confirmation of that age threshold and any additional legally required assurance before granting access.
- Collect and persist the affirmative declaration on the server. Record the account identifier, confirmed age threshold, attestation version, timestamp, Terms of Service version and privacy acknowledgment. Do not accept a client-side flag as authoritative.
- Self-attestation is a user declaration, not independent age verification. A Circle wallet, wallet signature or USDC balance is not evidence of age or identity.
- Do not request date of birth, legal name, government identification, Social Security number or biometric verification as a default age-gating requirement. Require KYC, age/identity verification, AML or sanctions screening whenever applicable legal or contractual obligations require those controls.
- Existing accounts must provide a valid attestation before continued restricted activity. Require renewed attestation when the applicable threshold or declaration changes, or when prior attestation is invalidated. Do not permit repeated onboarding attempts to bypass known ineligibility; provide a controlled review and correction process.
- Deny underage or non-attested users authenticated trading, paper trading and agent trading. Do not create new trading wallets or activate trading agents for ineligible accounts. Suspend trading eligibility when credible evidence contradicts an attestation; resolve the case through an authorized review without overriding mandatory checks.
- Keep additional verification configurable by jurisdiction, product and access tier. If counsel has not determined that self-attestation is sufficient, or a required verification capability is not available, deny the affected activity.

## 3. US jurisdiction policy

- Maintain a versioned, counsel-approved allowlist for all 50 states, DC and applicable US territories. Default every jurisdiction to UNREVIEWED and deny live trading until affirmatively approved.
- Track jurisdiction, product/market category, minimum age, permitted age assurance method (self-attestation or additional verification), applicable KYC/AML/sanctions obligations, authorization status, effective dates, legal basis, evidence, reviewer and next review date.
- Statuses: ALLOWED, RESTRICTED, UNREVIEWED, SUSPENDED. Only ALLOWED permits live trading, subject to all other controls.
- Evaluate Mantua's actual sports event contracts, venue structure and regulatory authorization. Do not infer legality from sportsbook legality, competitor availability or blockchain accessibility.
- Counsel must evaluate federal and state requirements, including any applicable CFTC authorization, litigation, orders and licensing obligations. Geofencing alone does not establish legality.
- Treat international locations as unsupported unless separately approved. No hardcoded state classifications are authorized by this document.

## 4. Geolocation verification

- Verify physical location, not merely residence, billing address or IP address. Use a suitable geolocation compliance provider with device location, IP and fraud signals.
- Require location permission and a sufficiently accurate, fresh verification before live order execution. Deny ambiguous borders, conflicting signals, unavailable permissions, stale attestations and provider outages.
- Detect VPNs, proxies, Tor, remote desktops, emulators, spoofed coordinates and tampered attestations. Do not rely on client-supplied location alone.
- Recheck on login, before each live execution using a valid short-lived attestation, and when location, device, network or policy changes. Configure attestation lifetime based on provider capabilities and legal requirements.
- Bind signed attestations to user, session/device, jurisdiction and expiration. Prevent replay and cross-account reuse.

## 5. Product access matrix

| User status                                                                          | Research                                   | Paper trading                              | Live trading / agent execution                             |
| ------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ---------------------------------------------------------- |
| Valid age attestation, approved location, all applicable gates passed                | Where approved                             | Where approved                             | Yes, only under an approved policy and after release gates |
| Valid age attestation, restricted or unknown location                                | Where permitted                            | Where permitted                            | No                                                         |
| Valid age attestation, additional legally required verification incomplete or failed | Where separately approved                  | Where separately approved                  | No                                                         |
| Missing or declined age attestation                                                  | Public information only, where permitted   | No                                         | No                                                         |
| Known or suspected underage / invalidated attestation                                | Public information only, where permitted   | No                                         | No                                                         |
| Required live eligibility verification unavailable                                   | Previously eligible access where permitted | Previously eligible access where permitted | No                                                         |

Self-attestation is the default proposed age gate, including for live trading only in jurisdictions where counsel expressly approves it. Do not impose independent verification solely because a user wants to trade live; require it when the approved policy or applicable obligations demand it. Research and simulated trading require separate legal review where applicable. Clearly label simulated activity; do not allow simulated balances to become redeemable funds.

## 6. Backend and agent enforcement

- Implement a centralized eligibility service and mandatory authorization middleware that evaluate recorded age attestation, jurisdiction policy, physical-location evidence and any policy-required additional checks. Frontend indicators are informational only.
- Apply checks to every live order, buy/sell, combo, split/merge where trading-related, order modification, delegated execution, API route, background worker, scheduled agent and wallet signing path.
- Revalidate queued orders immediately before submission. Cancel or suspend pending exposure-increasing orders when eligibility expires or changes; reconcile already submitted transactions.
- Agents inherit owner eligibility, jurisdiction, session restrictions and spending limits. Never use a server, agent wallet or relayer location as a substitute for the user's location. If unattended execution cannot satisfy location rules, disable it.
- Keep settlement, cancellation, redemption and withdrawals distinct from new trading. Establish counsel-approved procedures for existing positions and lawful access to funds when a user becomes restricted; do not automatically confiscate or freeze funds.
- Assess direct smart contract calls, transferable outcome tokens, secondary markets and alternative routers. Where required, enforce eligibility at the contract/settlement layer using expiring authorizations and controlled signing. API-only restrictions are insufficient if users can bypass them directly on-chain. Do not claim compliance until bypass risks are resolved.
- Preserve existing security controls, market lifecycle rules, kill switches and seeding restrictions. Do not enable live trading or fund wallets as part of this implementation.

## 7. UX requirements

- Onboarding: require two separate, initially unchecked confirmations: “I confirm that I am at least 18 years old” and “I agree to the Terms of Service and acknowledge the Privacy Policy.” Disable continuation until both are confirmed; validate and persist both server-side. Present any higher required age threshold or legally required additional verification only when applicable.
- Before live trading: explain location permission and verify jurisdiction.
- Restricted user message: "Live trading is unavailable in your current jurisdiction. Research and simulated trading may be available."
- Location failure: "We could not verify your location. Live trading is unavailable until verification succeeds."
- Age failure: "You do not meet the eligibility requirements for this service."
- Hide or disable live execution controls for ineligible users; never rely on UI alone. Do not silently switch live orders into paper orders.

## 8. Privacy, audit and operations

- Do not collect DOB or identity documents by default. If additional verification is legally required, minimize collected data and prefer provider references over raw documents. Minimize precise location data and retain jurisdiction-level results where appropriate. Encrypt sensitive data and restrict access. Define retention and deletion with counsel.
- Record age attestation and confirmed threshold, terms version, privacy acknowledgment, eligibility decision, account identifier, jurisdiction policy version, geolocation reference, any required additional verification reference, timestamp, reason code, action and correlation ID in protected audit logs. Never log raw identity documents or unnecessary precise coordinates.
- Require authorized review and auditable approval of jurisdiction policy changes; no support/admin bypass of statutory eligibility.
- Provide global and jurisdiction-specific emergency suspension controls. Invalidate cached approvals on policy changes. Alert on bypass attempts, outages and unusual denial rates.
- Establish recurring legal review and immediate review following relevant regulatory changes or court orders.

## 9. Acceptance tests

- Unchecked, missing or declined age attestation; explicit underage disclosure; valid adult attestation; higher legally required minimum age; outdated or invalidated attestation; existing accounts without attestation; and direct API attempts to bypass registration checks.
- Verify that eligible self-attested adults are not prompted for DOB, government ID or KYC under policies permitting self-attestation. Confirm that additional verification is required and enforced when policy mandates it, with pending, failed, expired or missing checks blocking affected activity.
- Approved, restricted, unreviewed, suspended and international jurisdictions; border ambiguity and interstate travel.
- Denied permissions, VPN/proxy, spoofing, stale or replayed attestation, device/session mismatch and provider outage.
- Direct API requests, agent wallets, queued jobs, combo orders, alternate routers and direct contract interactions cannot bypass restrictions.
- Policy revocation between order creation and execution blocks execution; pending orders and in-flight transactions reconcile correctly.
- Restricted users cannot create new exposure; approved cancellation, settlement and withdrawal paths remain available as legally permitted.
- Paper trading remains isolated from real balances; logs contain no unnecessary sensitive data.

## 10. Conditional verification and provider policy

- Do not select, purchase or integrate a third-party age or identity verification provider as a default requirement of this specification.
- If legal counsel identifies an obligation requiring additional age assurance, KYC, identity verification, AML or sanctions controls, document the jurisdiction, product, triggering activity, required verification method, legal basis and approval. Do not allow the affected activity until the required capability is implemented and validated.
- Evaluate existing Circle services and Circle Agent Wallet integration if those obligations arise. Obtain written confirmation of any checks performed, reliance rights and ability to bind results to the actual account owner. Wallet authentication and USDC settlement alone are not proof of age or compliant identity verification.
- Geolocation compliance remains mandatory for live trading. Evaluate and validate suitable location verification capabilities separately from identity verification. No provider is selected by this specification.

### Conditional verification integration requirements

- Maintain distinct server-side age attestation, geographic eligibility and policy-required additional verification decisions. Mark additional verification as NOT_REQUIRED only when an approved policy explicitly permits it; otherwise track NOT_STARTED, PENDING, PASSED, FAILED, EXPIRED or REVIEW_REQUIRED as applicable.
- If external checks are integrated, verify provider webhook signatures, timestamps and replay protection; process events idempotently and reconcile with authoritative provider records.
- Bind any required verification results to the Mantua account and authorized user/agent wallets; prevent cross-account reuse and review identity or ownership changes where applicable.
- Prefer minimal retained evidence and provide a controlled appeal and review process without bypassing mandatory gates.
- Where additional checks are required, test forged webhooks, duplicate events, verification revocation, provider timeouts, identity mismatch and account recovery. No live authorization may be granted when a required check fails or remains uncertain.

## 11. Release gates

1. Obtain legal approval of product authorization, jurisdiction allowlist, minimum ages and restricted-account servicing.
2. Obtain explicit legal approval for self-attestation in each applicable access tier and live jurisdiction; document any higher age thresholds and required additional KYC/AML, sanctions or age/identity verification. Validate the required location verification capabilities and privacy terms. Implement additional verification only as required, and block affected activity until it is ready.
3. Implement and independently test backend, agent and on-chain enforcement.
4. Update Terms of Service, Privacy Policy and Market Integrity documentation.
5. Complete security review, operational drills and compliance sign-off.
6. Obtain explicit founder approval before any live trading activation.

Until these gates are satisfied, live trading remains disabled. This specification does not authorize changes to existing production controls or expansion of the current testing scope.
