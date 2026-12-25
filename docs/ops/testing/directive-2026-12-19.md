# Application testing directive (founder, 2026-12-19)

**This is the current engineering priority.** It is in force from 2026-12-19 until the founder lifts it. It is recorded as D-193 in `docs/decisions/v2-open-decisions.md`. Testing sessions are recorded in `session-log.md` beside this file.

**Exceptions since (2026-12-24):** D-194 and D-195 (age gating, done), D-196 (research on rights-cleared data; paused again by D-200), D-197 and D-199 (capability plan, code and simulation), Phase B building, and since 2026-12-25 D-201 (product-first onboarding). On 2026-12-24 the founder instructed that authorized work in progress be finished, nothing new started, and work then return exclusively to testing and bug resolution. See `docs/ops/status/2026-12-24.md`.

Part 1 is the state of the restricted controls as read when the directive was recorded. Part 2 is the directive as the founder gave it.

## Part 1. State of the controls on 2026-12-19

Every check was a read. Nothing was changed.

| Control                            | Required                 | Found                                                                | How it was read                                                                |
| ---------------------------------- | ------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `SEEDER_LIVE`                      | Off                      | Not set in Vercel production, so off                                 | `vercel env ls production` (names only)                                        |
| Seeder wallet                      | Unfunded                 | Balance 0                                                            | `eth_getBalance` for `0x77cb…81ba` on Arc Mainnet (USDC is the native token)   |
| `VITE_GASLESS_ENABLED`             | Disabled                 | Not set in Vercel production                                         | `vercel env ls production`                                                     |
| `DB_BACKUP`                        | `0`                      | `0`                                                                  | `gh variable list`                                                             |
| `DB_BACKUP_MONITOR`                | Unset                    | Not set in Vercel production or as an Actions variable               | both lists                                                                     |
| `BACKUP_DATABASE_URL`              | Not configured           | Not among the repository secrets                                     | `gh secret list` (names only)                                                  |
| `DATA_USE_ENFORCE`                 | `1`                      | Set in Vercel production; the value cannot be read back              | `vercel env ls production`; set to `1` on 2026-12-16                           |
| `INFERENCE_GATE`                   | Unset                    | Not set in Vercel production                                         | `vercel env ls production`                                                     |
| `RESEARCH_AGENTS`                  | `0`                      | `0` as an Actions variable; not set in Vercel production             | both lists                                                                     |
| Forecasting kill switch            | On                       | **Not re-read.** Last confirmed on in production 2026-11-26 (D-178)  | The lifecycle log is in the production database; no restore has been run since |
| ESPN shadow training               | Suspended                | Suspended in code                                                    | PR #535 (D-191 E-2) is merged                                                  |
| Research vault                     | Sealed                   | Not re-read                                                          | Record only                                                                    |
| Quarantined evaluation corpus      | 130 examples quarantined | Not re-read                                                          | Record only (D-191)                                                            |
| Neon daily snapshots               | Existing configuration   | Not re-read                                                          | Needs the Neon console                                                         |
| R2 bucket locks                    | Disabled                 | Not re-read                                                          | Needs the Cloudflare console                                                   |
| Production database uploads to R2  | Not authorized           | None can run: `DB_BACKUP` is `0` and there is no backup database URL | as above                                                                       |
| `backup_reader` role without login | Kept                     | Not re-read                                                          | Needs a production database read                                               |

### One point for the founder

Section 7 says market consensus is the approved production forecasting baseline, and that experimental model signals are not exposed. Under D-181 (founder, 2026-12-07) the user-facing NFL analysis shows the `v_adjustments` model's probability and its gap to the market while `MANTUA_SCORE` is `1`, also under the kill switch. That is the state in production today: for Seahawks at Eagles on 2026-12-19, `/api/markets/analysis` returned source `model`, `v_adjustments`, 17.3% against the sportsbook's 15.0%. It is a display. The production slot, the paper loop and the trade calls are unchanged, and no signal is approved (D-163).

Nothing was changed. Whether the Mantua score stays on during testing is the founder's decision.

**Decided and done, 2026-12-19.** The founder: "Turn it off". `MANTUA_SCORE` was removed from Vercel production and from the Actions variables (which stops the score model's refresh), and production was redeployed. Read back afterwards: `/api/markets/scores` returns status `off` with no scores, and the analysis for all six NFL games on the slate returns source `market consensus` with no model and no score. That reading also confirms the forecasting kill switch is on: the response states that no approved production model is active. Turning the score back on is the founder's instruction under D-181; nothing in the code was removed.

## Part 2. The directive

### Mantua.AI: Application Testing Directive

**Effective date:** December 19, 2026
**Duration:** Until explicitly lifted by the founder
**Primary objective:** Application testing, stability, user experience validation and bug resolution.

### 1. Engineering priorities

For the next several days, I will be personally testing Mantua.AI. Engineering activity must support this objective.

The priorities are:

1. Application functionality.
2. User experience and usability.
3. Bug identification and resolution.
4. Application stability and reliability.
5. Security and data integrity.
6. Regression testing.

Do not initiate new development work simply because an outstanding task exists in a previous implementation plan.

Do not introduce new features, expand infrastructure, initiate new research experiments or make architectural changes without my explicit approval.

### 2. Workstream disposition

| Workstream                           | Status                            |
| ------------------------------------ | --------------------------------- |
| Open source integration              | Completed                         |
| Historical forecasting research      | Closed                            |
| Data and model ownership             | Paused                            |
| Database recovery infrastructure     | Existing safeguards maintained    |
| Independent backup infrastructure    | Paused after synthetic validation |
| On-chain infrastructure development  | Built; activation deferred        |
| External security review preparation | Prepared; delivery deferred       |
| Production activation                | Deferred                          |
| Application testing                  | Active priority                   |

Preserve all existing documentation, implementation plans, outstanding decisions, acceptance criteria and activation checklists.

Deferred work is not cancelled, completed or waived.

### 3. Application testing scope

Support testing of the existing application across the following areas.

#### User experience

- Landing page and home page.
- Navigation and feature discoverability.
- Account creation and authentication.
- Wallet creation and management.
- Profile and portfolio.
- Desktop and mobile responsiveness.
- Loading states, error messages and empty states.
- Consistency across application pages.

#### Sports coverage

Validate existing functionality across:

- NFL
- NBA
- WNBA
- MLB
- NHL
- NCAA football
- NCAA basketball
- Supported soccer leagues

Verify schedules, scores, matchup information, market availability and season status.

Confirm that supported market interactions are consistent across sports where markets are available. Do not fabricate markets or enable unsupported trading functionality.

#### AI agents and analysis

Validate:

- Home page chatbot.
- Sports Agent creation and management.
- Matchup and market analysis.
- Daily brief.
- Market discovery.
- Thesis development.
- Exposure and portfolio analysis.
- Voice interactions.
- Existing charts and visualizations.
- Accuracy and consistency of tool responses.
- Graceful handling of unavailable data.

Do not introduce new forecasting models or experimental signals.

#### Trading and portfolio

Validate existing functionality using simulated funds or isolated test environments:

- Market selection.
- Buy and sell interactions.
- Paper trading.
- Combo construction.
- Position management.
- Portfolio calculations.
- Transaction and activity history.
- Error handling.
- Market lifecycle and resolution behavior.

Do not initiate real capital movements or activate automated liquidity seeding as part of testing.

### 4. Bug resolution protocol

For each reported bug:

1. Reproduce the issue.
2. Identify the root cause.
3. Determine the affected components and severity.
4. Implement the smallest appropriate correction within the approved scope.
5. Add or update regression tests.
6. Run relevant validation and required CI checks.
7. Document the correction and verification results.

Avoid unrelated refactoring, dependency upgrades, architectural changes and feature additions.

Do not convert a bug report into a broader implementation initiative.

If a correction requires modifying a frozen security path, request explicit approval before proceeding.

### 5. Bug severity and escalation

| Severity    | Definition                                                                                         | Response                                |
| ----------- | -------------------------------------------------------------------------------------------------- | --------------------------------------- |
| P0 Critical | Security vulnerability, unauthorized access, financial risk, data corruption or application outage | Escalate immediately and contain safely |
| P1 High     | Core functionality unavailable or materially incorrect                                             | Prioritize resolution                   |
| P2 Medium   | Partial functionality failure or significant usability problem                                     | Resolve during testing                  |
| P3 Low      | Cosmetic issue or minor inconvenience                                                              | Record and resolve as appropriate       |
| Enhancement | New capability or functionality expansion                                                          | Defer unless explicitly approved        |

Escalate identified unauthorized data transfers or other data rights violations immediately.

Do not conceal unresolved problems or classify them as resolved without verification.

### 6. Production configuration restrictions

Maintain the following configuration and operational safeguards:

| Control                           | Required state                              |
| --------------------------------- | ------------------------------------------- |
| `SEEDER_LIVE`                     | Off                                         |
| Seeder wallet                     | Unfunded                                    |
| `VITE_GASLESS_ENABLED`            | Disabled                                    |
| `DB_BACKUP`                       | `0`                                         |
| `DB_BACKUP_MONITOR`               | Unset                                       |
| `DATA_USE_ENFORCE`                | `1`                                         |
| `INFERENCE_GATE`                  | Unset, pending explicit activation decision |
| `RESEARCH_AGENTS`                 | `0`                                         |
| Forecasting kill switch           | On                                          |
| ESPN shadow training              | Suspended                                   |
| Research vault                    | Sealed                                      |
| Quarantined evaluation corpus     | All 130 examples remain quarantined         |
| Neon daily snapshots              | Maintain existing configuration             |
| R2 bucket locks                   | Disabled                                    |
| Production database uploads to R2 | Not authorized                              |

Do not weaken existing security or data governance controls.

The disabled inference gate does not constitute authorization to transfer restricted third party data to external model providers.

### 7. Quantitative research freeze

The historical confirmatory research phase is closed.

- Preserve EXP-036 through EXP-042 and their documented results.
- Preserve dataset fingerprints, evaluation artifacts and run metadata, subject to applicable retention rights.
- Keep consumed holdouts permanently marked as consumed.
- Do not reopen the research vault.
- Do not modify model promotion criteria.
- Do not approve or expose experimental model signals.
- Preserve the original stored 2026 forecast.
- Defer the January scoring script until shortly before the scheduled evaluation.
- Preserve the prospective 2027 protocol as a draft.
- Do not initiate prospective data collection without the necessary rights clearance.

Maintain market consensus as the approved production forecasting baseline.

### 8. Data and model ownership

Maintain all existing D-191 decisions and execution constraints.

Defer the following:

- nflverse licensing decision.
- Sportradar contractual retention review.
- Python and R runtime integration.
- Expansion of settlement data permissions.
- Customer deletion implementation.
- Additional data infrastructure development.
- Additional infrastructure purchases.
- New model training initiatives.

Customer deletion requirements remain outstanding before public launch.

Do not introduce new data sources, authorize new data uses or expand external processor access without approval.

### 9. Independent backup infrastructure

The R2 synthetic validation phase is complete for the purposes of this testing period.

Preserve the documented results, including the four successful runs and the unexplained retrieval failure.

Defer:

- Investigation of the intermittent HTTP 400 retrieval failure.
- Verification of synthetic object lifecycle removal.
- Multipart upload validation.
- Bucket lock testing.
- Production backup database credentials.
- Second offline copy of the encryption key.
- Production retention authorization.
- Scheduled backup activation.
- Missed backup monitor activation.

Keep the `backup_reader` role without login access and do not configure `BACKUP_DATABASE_URL`.

Do not upload production data to R2.

Maintain the existing Neon recovery and snapshot configuration.

### 10. External security review and activation

Preserve the pinned security review baseline at commit `e215542a`, the sanitized archive, checksums, reviewer verification items and freeze checker.

Do not share the review archive without my explicit authorization.

Defer:

- External reviewer engagement.
- NDA and reporting channel arrangements.
- Circle entity separation.
- Owner override keystore creation.
- Recovery key preparation.
- Remaining operational drills.
- Additional Circle swap gas validation.
- Gasless execution validation.
- Seeder capital configuration.
- Seeder wallet funding.
- Production activation.

The external security review and existing activation requirements remain mandatory before automated seeding is authorized.

The v3 sell failure remains partially resolved, pending independent verification. Do not represent it as fully resolved.

### 11. Security freeze exceptions

The existing documented exceptions for PR #559 and PR #564 are approved, limited strictly to the changes already assessed.

- PR #559: Backup heartbeat configuration.
- PR #564: Research script entry.

Preserve both exceptions in the security review documentation.

Do not change the pinned baseline, weaken the freeze checker or treat these exceptions as authorization for additional changes.

All future modifications to frozen paths require explicit approval.

### 12. GitHub and deployment discipline

- Maintain required CI and security checks.
- Do not bypass failed checks.
- Escalate GitHub billing problems when they prevent necessary testing or bug resolution.
- Keep PRs narrowly scoped.
- Preserve existing deployment safeguards.
- Do not deploy unrelated changes.
- Do not change production environment variables without authorization.
- Do not bypass tool permissions or approval requirements.

### 13. Reporting requirements

For each testing session, maintain a concise record containing:

- Issues reported.
- Issues reproduced.
- Severity.
- Root cause.
- Corrections implemented.
- Regression tests.
- PR and deployment status.
- Remaining blockers.
- Decisions requiring my approval.

Do not repeatedly surface deferred workstream tasks unless I request them or an issue becomes immediately relevant to application security, compliance, availability, data integrity or testing.

### 14. Definition of success

The objective of this testing period is a more stable, reliable and usable Mantua.AI application.

Success is measured by:

- Existing functionality working as intended.
- Fewer reproducible bugs.
- Consistent user experiences.
- Reliable agent responses.
- Accurate application data.
- Successful regression tests.
- Preservation of all existing security safeguards.

Success is not measured by the number of new features, experiments, integrations or infrastructure components completed.

### Final directive

Effective immediately, transition to application testing and bug resolution mode.

Record this directive as the current engineering priority in the appropriate project documentation.

Acknowledge the directive and confirm the current operational restrictions. Do not begin another implementation initiative or create a new development backlog.

Wait for my application testing feedback and address the issues I identify.

All deferred workstreams remain paused until I explicitly authorize their resumption.
