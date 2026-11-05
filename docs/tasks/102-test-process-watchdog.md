# Task 102 — Test-process watchdog and a CI job time bound

## Task description

Twice on 2026-11-05 the CI job's "Server tests" step hung on pull request
#198 (run 41953807945, attempts 1 and 2): every test in
`server/src/middleware/kill-switch.test.ts` passed, then that file's child
process (pids 6681 and 6761 in the runner's orphan list) never exited and
`node --test` waited on it for 48 and 14 minutes until the job was
cancelled by hand. The same code passed on `main` (0e7f438, 41cdf4c), in a
full local run under the CI environment (1502 tests, 74 s), and on the
next CI run of the same pull request with a diagnostic watchdog loaded
(commit 0b756e7, server tests 4 m 49 s, watchdog silent). The cause is
not visible in the logs: a hung child's stderr is held by the runner's
in-order reporter until the file finishes, which it never does.

This task makes such a hang diagnosable and bounded:

- `server/src/test-watchdog.ts`, loaded into every test child through
  `--import` in the server `test` script. It arms only where
  `NODE_TEST_CONTEXT` marks a child. A child still alive four minutes
  after loading prints `process.getActiveResourcesInfo()` and its active
  handles to stderr and exits 1, so the file fails with the evidence
  instead of hanging the run. `TEST_WATCHDOG_MS` overrides the delay.
- `timeout-minutes: 30` on the CI job, so any other stall fails in half
  an hour rather than the six-hour default.

## Success criteria

- [x] The watchdog fires on a file that leaks a `setInterval` (verified
      locally with `TEST_WATCHDOG_MS=2000`: prints resources and handles,
      exits 1, the file is reported as failed).
- [x] The watchdog is silent on a clean file and on the full suite
      (local run: 1502 tests, 1501 pass, 1 skipped; CI run 41962263484:
      green, server tests 4 m 49 s).
- [x] The parent `node --test` process, which legitimately lives longer
      than four minutes, is never armed (gated on `NODE_TEST_CONTEXT`).
- [x] `tsc -b --noEmit`, `eslint --max-warnings 0` and Prettier clean.
- [x] The CI job carries a 30-minute bound.

## Failure conditions

- A legitimate test file that takes longer than four minutes would be
  killed; none takes more than a few seconds today, and the delay is
  overridable per run.
- The watchdog must never mask a failure: it only acts after the file's
  tests have had four minutes, and it exits non-zero.

## Edge cases

- `process._getActiveHandles` is private and omits timers; the
  `getActiveResourcesInfo()` line covers those.
- A child that hangs _during_ a test, not after, is already covered by
  `--test-timeout` semantics per test where set; the watchdog still bounds
  it at four minutes.

## Out of scope

- The root cause of the 2026-11-05 hang. It did not reproduce with the
  watchdog loaded; the next recurrence will print the handle list, and
  that is the input for the fix.

## Implementation checklist

- [x] Watchdog module, gated on the child marker, unref'd timer.
- [x] `--import` wired into the server test script.
- [x] CI job time bound with a comment naming this task.
- [x] Local verification (leak fires, clean file silent, full suite green).
- [x] Task document.
