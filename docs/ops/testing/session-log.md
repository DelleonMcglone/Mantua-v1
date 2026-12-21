# Application testing: session log

One section per testing session, newest first, under the directive of 2026-12-19 (`directive-2026-12-19.md`, D-193). Severity is P0 to P3 or Enhancement, as the directive defines them. An issue is marked fixed only after the correction is verified.

Each session records:

| Issue | Reproduced | Severity | Root cause | Correction | Regression test | PR and deployment | Status |
| ----- | ---------- | -------- | ---------- | ---------- | --------------- | ----------------- | ------ |

followed by the remaining blockers and the decisions that need the founder's approval.

## Sessions

### 2026-12-20 (first session)

| Issue | Reproduced | Severity | Root cause | Correction | Regression test | PR and deployment | Status |
| ----- | ---------- | -------- | ---------- | ---------- | --------------- | ----------------- | ------ |
| Home page chat answers "Something went wrong. The analyst hit an unexpected error." | Not re-run (each attempt would fail the same way). Confirmed in the production log: two `analyze chat stream failed` records, 2026-12-21 00:08:55Z and 00:11:00Z | P1 (the analyst chat is unavailable to every user; the Sports Agent and support chat use the same key) | The Anthropic API refused both requests with `400 invalid_request_error`: "Your credit balance is too low to access the Anthropic API." The account that owns the production `ANTHROPIC_API_KEY` has no credits left. Same cause as 2026-12-04. No code fault. | None in code. The founder adds credits in the Anthropic console (Plans & Billing); no deploy or variable change is needed. | None (nothing changed) | This record only | Open, waiting on credits; to be verified with one chat question afterwards |

Remaining blockers: the analyst chat, the Sports Agent and the support chat stay down until the balance is topped up.

Decisions for the founder: add credits (and, if wanted, turn on auto-reload in the console so the balance cannot run out mid-test). Deferred as an Enhancement, not started: a clearer message in the app when the model provider refuses a request for billing reasons.
