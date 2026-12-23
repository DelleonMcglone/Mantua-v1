# Age gating and US geofencing: phases 1 to 3

Status of the build against `age-gating-geofencing-spec.md`. Authorized by the founder on 2026-12-23 for phases 1 to 3 only (D-194). This is not a legal determination and it activates nothing.

## What is built

| Phase                  | Spec        | What exists                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Age attestation     | 2.2, 2.3, 7 | A signed-in user meets an onboarding dialog with two unticked confirmations; Continue is held until both are ticked. The server validates both, checks the versions are current, and records the declaration with the account, the confirmed age, the declaration version, the Terms version, the Privacy version and the time. The Terms and Privacy acceptances are written in the same transaction. No date of birth, name or document is asked for. |
| 2. Jurisdiction policy | 3           | A versioned, insert-only policy table for 50 states, DC and five territories. A jurisdiction with no recorded row is UNREVIEWED. No state is classified in code. Changes go through an operator route and each one names its reviewer; ALLOWED also needs the legal basis, the evidence and the next review date.                                                                                                                                       |
| 3. Eligibility service | 5, 6, 8     | One function decides research, paper trading and live trading from the recorded attestation, the location evidence, the policy in force and any policy-required extra check. Anything missing, stale, unknown or unavailable is a denial with a reason code. Recorded decisions go to an insert-only audit table with a correlation id and no coordinates.                                                                                              |

Migration `0090_eligibility.sql` adds the three tables. Rows are never updated; policy rows are never deleted.

## What this does not do yet

- **Nothing on the trading paths calls the eligibility service.** The trade, combo, agent and scheduled paths are unchanged, so the service decides and records but does not yet block an order. That is phase 5, and it touches paths frozen for the external security review.
- **The age attestation is enforced by the onboarding dialog and recorded on the server, but the other API routes do not yet require it.** A request sent straight to, say, the paper trading route is not refused for a missing attestation until phase 5.
- **No location provider is selected.** Phase 4's interface exists (`server/src/lib/eligibility/location.ts`) with a deny-all default in force, so the service is given no location evidence and its answer for live trading is always a denial (`LOCATION_UNAVAILABLE`). See "Phase 4 interface" below.
- **Wallet creation is unchanged.** The spec says not to create trading wallets for ineligible accounts; the wallet code is in a frozen path and is left for phase 5.
- **Direct contract calls are not addressed.** The router on Arc is public. Section 6 of the spec says API-only restrictions are insufficient in that case; this needs its own design, a contract change and a new review.
- **No jurisdiction is approved.** Every one reads UNREVIEWED until counsel's decision is recorded.

## How it behaves

Attestation states: `valid`, `missing`, `declined`, `outdated`, `underage`, `invalidated`.

- A declaration is `outdated` when the declaration wording version changes or a higher age is required. The user is asked once more.
- An under-age disclosure, or a review that withdraws a declaration, blocks the account. Submitting the form again does not lift the block. An operator review can clear it, after which the user must declare again.
- Research and paper trading need a valid declaration at 18 or over and no location.
- Live trading needs, in order: a valid declaration; location evidence bound to the user and session, unexpired and not flagged; a US jurisdiction; an ALLOWED policy; a declared age at or above the policy's minimum; and, where the policy says so, a passed extra check.

## Choices made here that the spec leaves open

These are defaults, for the founder and counsel to confirm or change.

1. The onboarding dialog blocks the whole signed-in app, not only trading. Logged-out browsing is untouched.
2. If the eligibility read fails, the dialog shows "We couldn't check your eligibility" with a retry. A failed read is not treated as a pass.
3. Research and paper trading are allowed with a valid declaration wherever the user is. The spec says "where permitted"; no per-place rule exists for these tiers yet.
4. A declaration does not expire with time; only a wording change, a higher required age or a review ends it.
5. A Terms or Privacy version change does not by itself ask for the age again. The existing Terms gate on the trade ticket handles a new Terms version.
6. The dialog has an "I am under 18" link. Using it blocks the account until a review clears it.
7. The operator key proves the caller is the operator, not that counsel approved. The reviewer, legal basis and evidence fields are the record of that.

## Operator routes

All need `Authorization: Bearer <MANTUA_OPS_KEY>`.

- `GET /api/ops/eligibility/jurisdictions` lists every jurisdiction with the policy in force.
- `POST /api/ops/eligibility/jurisdictions` records a change. Fields: `jurisdiction` (`US-NJ`), `status`, `reviewer`, and optionally `minAge`, `ageAssurance`, `obligations`, `effectiveFrom`, `effectiveTo`, `legalBasis`, `evidence`, `nextReviewDate`, `note`. A SUSPENDED row takes effect at once and is the jurisdiction-level emergency stop.
- `POST /api/ops/eligibility/attestation-review` with `privyUserId`, `action` (`invalidate` or `clear`), `reviewer` and `note`.

## Phase 4 interface (added 2026-12-23, D-195)

The founder asked for the provider interface with the deny-all default. No provider is chosen, bought or integrated, and nothing changes for a user.

- `LocationProvider` is what a geolocation compliance provider implements: it is given the user, the session and the opaque payload its own client SDK collected, and reports a jurisdiction, its reference for the check, the times, the accuracy and nine fraud signals (VPN, proxy, Tor, remote desktop, emulator, spoofing, tampering, conflicting signals, border ambiguity).
- `ACTIVE_LOCATION_PROVIDER` is `denyAllProvider`, which never verifies anyone. Replacing it is a release decision: a contracted provider, counsel's validation and the founder's approval.
- A provider's report is not trusted as it stands. It becomes usable evidence only if it is for this user and this session, dated within the last 30 seconds, and not in the future. Any fraud signal, or a fix coarser than 500 metres, marks it untrusted. Evidence lasts the shorter of the provider's own expiry and 60 seconds. A provider that throws or takes longer than 5 seconds is treated as down.
- The 30 second, 60 second, 500 metre and 5 second values are conservative placeholders. The spec leaves them to the provider's capabilities and legal requirements.
- Evidence requires a session. The eligibility service is not yet given one by any caller, so even a real provider could not pass until phase 5 supplies it.
- No coordinate is stored or logged; only the jurisdiction and the provider's reference are kept.

Not built: the client side that asks for location permission and collects the provider's payload, any provider adapter, and stored location attestations.

## Remaining phases

| Phase                                                             | Blocked on                                                                              |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 4. Geolocation provider                                           | Choosing and contracting a provider; counsel's validation                               |
| 5. Enforcement on trade, agent, scheduled and wallet paths        | The review freeze on `server/src/middleware`, `server/src/lib/circle` and related paths |
| 6. Location explainer and the live-trading messages in the client | Phases 4 and 5                                                                          |
| 7. The rest of the section 9 acceptance tests                     | Phases 4 and 5                                                                          |
| Contract-level enforcement                                        | A separate design, a redeploy and a new review                                          |

The release gates in section 11 of the spec are all still open.
