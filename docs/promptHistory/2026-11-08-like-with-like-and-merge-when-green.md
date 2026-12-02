# Prompt history — like with like, and merge-when-green in the repo (Task 113)

**Original (owner, 2026-11-08):** quoting the Task 112 close-out —
"Polymarket and Kalshi share one shape, one minute of cache, and the same
guardrails: the same team on every side, in-play prices shown but never
compared" — "make comparable". And, on the note that GitHub auto-merge was
disabled and the PR monitor refused: "auto merge to github".

**Refined:** (1) The guardrail is "never across game states", not "never
in play". A venue price for a game in play is compared with Mantua's
in-play estimate and with the other venue's in-play price; a pregame venue
price with the pregame estimate and the pregame book line; nothing across.
The slate's live list, the brief's snapshot and the prices card all carry
the like-with-like gap and name the state. (2) GitHub auto-merge and branch
protection are not available on this private repository's plan, so
merge-when-green lives in an Actions workflow: when CI or Browser E2E
completes for an `automerge`-labelled PR and every required check run on
the commit is green, it squash-merges and then dispatches the main-branch
workflows that a token-made merge would not trigger; an `AUTOMERGE_TOKEN`
secret turns the merge into a user action and skips the dispatch.

**Why the refinement is better:** "shown but never compared" discarded a
real, synchronized comparison and read as a gap in the product; the spec
only forbids mixing states. For merging, the only lever the plan allows is
Actions, and the workflow reproduces the one thing the owner wants —
nothing lands before CI and the browser suites pass — while keeping the
post-merge production guard running.
