# SC-4: a refund lowers the day its reservation was made

**Date:** 2026-12-23
**Scope:** `lib/spending-cap.ts`, `lib/spend-progress.ts`, `lib/agent-send.ts`, the agent
trade and combo paths, and three **frozen** files in `lib/circle`: `finalize.ts`,
`finalize-agent-trade.ts` and the test `finalize.test.ts` (one line of test data). No
migration.
**Approval:** the founder approved changing those three frozen files on 2026-12-23,
before the merge.

## The finding

`reverseSpending` always lowered today's ledger row. With a $500 cap: reserve $400 on
day D, reserve $450 on D+1, then D's trade is reported failed. D+1 dropped to $50 and
another $450 was allowed, so $900 could be spent on D+1.

## The fix

- Reserving returns the UTC date of the row it wrote. A refund must name that date,
  lowers only that row, and never creates one.
- The date is stored with the pending execution as `provisionalSpendDate`, inside the
  existing JSON payload. The trade, combo and transfer code each store it in one place.
- The Circle finalizer reads it and passes it to the refund.
- **With no valid date, nothing is refunded.** The execution is still finalized and
  audited, and a warning is logged.

## Changes to the frozen files

- The three payload schemas accept the optional date. A malformed one reads as absent,
  so it can never stop a finalization.
- One shared function builds the refund, replacing three copies.
- The refund effect carries the date to `reverseSpending`.

The finalization claim, the outcomes and the recording of confirmed spends are
unchanged. Audit entries are unchanged except that their parameters now include the
reservation date.

## Remaining limitations

- **Trades in flight during the deploy** have no stored date. If one fails, its
  reservation is held until 00:00 UTC.
- **The previous version ignores the date.** A trade stored by this version but
  finalized by the old one, during the deploy or after a rollback, is still refunded to
  today.
- **A refund after midnight does not help the user that day.** It corrects the earlier
  day's record only, which is the point.
- **A reservation checked just before midnight can be written just after it.** It is
  written, and later refunded, on the new day. The same lock serializes both days.
- **SC-1, SC-3 and the other open findings are not changed.**

## Evidence

- `reserved-spend-db.test.ts` runs the real reservation, trade, combo, transfer and
  finalizer code against Postgres with the clock moved across midnight, including the
  case above. CI has no database, so it is skipped there.
- `spend-progress.test.ts`, `security-audit.test.ts` and `finalize.test.ts` cover the
  stored date, the missing or malformed date, the finalizer passing it on and the row a
  refund lowers. They run in CI.
- An independent review approved the change with notes, which are applied here.
