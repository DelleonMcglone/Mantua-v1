# Hook verification runs

Dated records written by the `verify-hooks` GitHub Actions workflow
(Task 105): `contracts/script/verify-hooks.ts` run from a GitHub runner,
which can reach Arc Mainnet's public RPC, with `--out=` pointing here. Each
file is the script's report as rendered on that run: deployed or not,
bytecode size and keccak256 hash, the permission flags decoded from the
hook address, and whether they match the expected set. The current
summary lives in `../hook-deployments.md`; these files are the evidence
trail behind it and are never edited after the run.

What a run proves: bytecode is present at the pinned address, its hash is
unchanged since the previous record, and the permission bits are the
expected ones. What it does not prove: that the bytecode is a build of
the pinned source commit (that is the `forge verify` done in Task 076).
