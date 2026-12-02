# Task 091 — Deployment documentation and hook attestation corrections

The documentation workstream the owner split off from the P0 readiness
assessment (`docs/audits/2026-11-04-p0-readiness-assessment.md` on #184,
findings P0.1-1, P0.1-3, P0.1-4, P0.2-1, P0.2-7): "treat the hook
attestation and documentation issues as a separate production-readiness
workstream." Branch `091-docs-attestation`. No behaviour change; one
user-visible string in an API response.

## Task description

Five places said something the deployment records contradict:

| Where                                                   | Said                                                                                                         | Now says                                                                                                                                                                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `README.md` status callout                              | Mantua's contracts "are awaiting their Arc Mainnet deployment… stay dark"                                    | deployed 2026-09-30 / hook 2026-10-10 / escrow 2026-10-01; what stays configuration-gated (signer, Circle, escrow address) and how the app degrades without them                                                                                 |
| `README.md` "Built with"                                | hook "deployment is pending (address env-driven, null until deployed)"                                       | live at `0x5E9a…28c0` since 2026-10-10; earlier markets stay on `0xb23d…28c0`; pinned in `v4-contracts.ts`                                                                                                                                       |
| in-app docs contract table                              | `0xb23d…28c0` as the Dynamic Market Hook                                                                     | `0x5E9a…28c0` first, the previous hook as its own row with its date                                                                                                                                                                              |
| `docs/security/hook-deployments.md` + `verify-hooks.ts` | pinned source `49fbc60` (2026-09-22, docs-only, pre-fee-change)                                              | pinned `3fcfe93` (the `main` commit carrying the Task 076 hook source); a note says the bytecode row is from the 2026-10-10 run and must be re-verified by the next `verify:hooks` from a host with Arc access; the Task 076 sign-off stays open |
| `server/.env.example`                                   | hook addresses "deployment pending", no forecast flags                                                       | addresses pinned in code; escrow from `AGENTIC_COMMERCE_ADDRESS`; legacy hook vars labelled; `CALIBRATED_FORECAST_WEIGHT` and `TEAM_STRENGTH_MODEL_ENABLED` documented, unset by default                                                         |
| `agent-sports-tools.ts` `teamStrengthStatus`            | with the flag on: "shadow requested but candidate inputs are not ingested — offline only" (Task 085 wording) | with the flag on: shadow mode is running, rows are in the ledger and read by `/api/calibration.shadow`; off: offline evaluation only                                                                                                             |

## Success criteria

- [x] No statement in the README, the in-app docs or `.env.example`
      contradicts `deploy/*/README.md` or `v4-contracts.ts`.
- [x] The attestation's pinned commit carries the deployed hook's source;
      the attestation states plainly what has and has not been
      re-verified.
- [x] The shadow flag is discoverable from `.env.example` with its effect
      and its reader.
- [x] The API's `teamStrengthStatus` describes Task 087 behaviour.
- [x] Typecheck, lint, Prettier, server and client suites green; the
      agent-sports-tools tests still pass.

## Failure conditions

- Any claim about the production environment's values — none made; the
  README describes gates in configuration terms.
- Ticking a Task 076 checklist item — none ticked; the sign-off and the
  `quoteFee` probe remain the owner's.
- Editing `env.ts` — the legacy hook variables stay in the schema (the
  x402 portfolio reader still accepts them); only the example file's
  comment changed.

## Edge cases

- Markets created before 2026-10-10 still carry the previous hook in
  their pool key; both rows are in the in-app table so a user reading an
  older market's pool on the explorer finds the right contract.
- `3fcfe93` is not in a shallow clone's history; the attestation links
  the full SHA.

## Out of scope, recorded

- Re-running `npm run verify:hooks --write` (needs Arc RPC) and the Task
  076 security sign-off.
- The `test-mantua.vercel.app` ↔ `mantua.ai` project mapping in the
  workflows (open question 3 of the assessment).
- The external review steps in the owner's process (o3, Gemini via the
  `llm` CLI) were not run: the CLI is not available in this environment.
