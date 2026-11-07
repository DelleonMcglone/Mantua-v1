# Task 109 — Security pass and sign-off for the Task 076 hook address

Owner, 2026-11-07, after asking "What Task 076 security sign-off?" and
hearing that the Oct 10 hook redeploy outran the security process: "Im
giving permission to fill it in."

## Task description

Task 076 removed the regular-season 0% gate from the Dynamic Market Hook
fee model and redeployed the hook at `0x5E9a32fb180A2ACE6a17D85eB696a27Ce5C028c0`
on 2026-10-10. The fee review that covers the hook
(`docs/security/dynamic-market-fee-review.md`, 2026-09-12) was written
against the gated source and says in its scope note that the amended hook
"needs its own review pass and sign-off before deployment". The ship-gate
document (`docs/security/sign-off.md`) stops at addendum D (2026-10-01).
The last line of Task 076's deployment checklist, "Security pass and
sign-off for the new hook address", has been unticked since.

This task closes it:

1. **Review pass** on the Task 076 source diff (`3fcfe93`): what the gate
   removal exposes, every §44 failure condition re-walked, L-03 re-reasoned
   now that every pool pays, static analysis status, and a recorded run of
   the hook's unit, fuzz, invariant and 100 000-call sweep suites against
   the deployed source — appended to the fee review as §13.
2. **Addendum E** in `sign-off.md`: what changed since D, rails
   re-verified, the L-03 note under every-season fees, the owner's written
   acceptance (given in session 2026-11-07), and what the addendum does
   not do.
3. **Bookkeeping**: Task 076 checklist, `hook-deployments.md`,
   `findings.md` L-03 status, the D-105 amendment pointer, the readiness
   assessment's "still open" line.

The suite run needs CI: the contracts workflow only ran the gating fork
test, so a `workflow_dispatch` step that runs
`test/hooks/dynamic-market/*` was added first (#218) and dispatched on
`main`: run 42403685936, 167 tests passed, 0 failed.

## Success criteria

- [x] §13 of the fee review walks the diff file by file, re-walks the §44
      table, re-reasons L-03, states the Slither position honestly and
      cites the suite run by id with its pass counts.
- [x] Addendum E records the owner's acceptance with the conditions at
      acceptance, and names what it does not do (human audit, Slither
      re-run, the `quoteFee` probe).
- [x] Task 076's sign-off line is ticked with a pointer; the `quoteFee`
      probe line stays open (blocked on the first market).
- [x] `hook-deployments.md`, `findings.md`, the D-105 amendment and the
      readiness assessment agree with the above.
- [x] Prettier clean; pre-commit passes.

## Failure conditions

- An acceptance recorded without the owner's words — the owner's message
  is quoted in E4.
- A suite result quoted from memory — every count comes from the cited
  workflow run.
- A claim that Slither was re-run — it was not (the solc binary host is
  blocked from this environment); E5 and §13 say so.

## Edge cases

- The sign-off document's D2 said an external audit's findings would
  "append here as addendum E". E is now this addendum; an external audit
  appends as F. Recorded in E5 so the pointer is not lost.
- The earlier hook `0xb23d…28c0` still exists on chain with the gated
  bytecode; no mainnet market points at it (factory count 0), and
  `DYNAMIC_MARKET_BY_CHAIN` routes new markets to `0x5E9a…28c0`.

## Out of scope

- The `quoteFee` probe (needs the first market and the market signer key).
- A human audit (sign-off D2: owner's residual risk).
- Any contract change.
