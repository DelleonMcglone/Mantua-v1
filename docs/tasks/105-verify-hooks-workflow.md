# Task 105 — Hook verification from a GitHub runner (roadmap P0.1)

## Task description

The P0.1 readiness assessment (`docs/audits/2026-11-04-p0-readiness-assessment.md`)
could not verify onchain state: the cloud environment's network policy
denies Arc Mainnet's RPC and explorer, and three later sessions were
denied the same way. `docs/security/hook-deployments.md` still carries
the 2026-10-10 bytecode row with a note that it "has not been re-verified
against a build of the pinned commit". The scorecard workflow (Task 093)
showed that a GitHub runner reaches hosts the sessions cannot.

- `contracts/script/verify-hooks.ts`: `--out=<path>` writes the report to
  a path (creating its directory); `--write` is unchanged.
- `.github/workflows/verify-hooks.yml` (new, manual): runs the script
  against the public RPC with the hook address as an input, writes a
  dated record under `docs/security/verification-runs/`, uploads it and
  pushes it to a branch `verify-hooks/<date>-<run id>` for a pull
  request. `contents: write` only; no secret; `eth_getCode` only.
- `docs/security/verification-runs/README.md`: what a run proves and
  what it does not.

## Success criteria

- [x] The workflow runs on a dispatch and pushes a dated record.
- [x] The record reports the hook deployed at the pinned address with
      its permission bits matching, and a bytecode hash to compare with
      the 2026-10-10 row (`0x5ca87865b1bb2c5d…`).
- [x] `hook-deployments.md` names the record in its notes (done in the
      pull request that carries the first record).

## Failure conditions

- A run that writes anywhere but `docs/security/verification-runs/` —
  the push step adds that directory only.
- Any chain write — the script sends `eth_getCode` only.

## Out of scope

- Proving the bytecode is a build of the pinned commit (Task 076's
  `forge verify`), and the Task 076 `quoteFee` probe, which needs a
  market's pool key from the database and therefore the owner's machine.
- The Task 076 security sign-off (owner's).
