# Correcting the append-only line history

`event_line_history` is append-only from migration 0091: one trigger
(`event_line_history_immutable`) refuses every UPDATE and DELETE, and a second
(`event_line_history_no_truncate`) refuses every TRUNCATE. That is the
point of the table, so the normal answer to "this row is wrong" is **not** to
change it.

This page is the only authorized way to correct or remove a row. It closes
finding MG-2 of the PR #576 review.

## 1. Prefer a correction that changes nothing

| Situation                                          | What to do                                                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A later observation supersedes an earlier one      | Nothing. Readers take the latest row at or before their as-of time.                                                                                                |
| A row was recorded with a wrong price              | Leave it. Record the error in the decisions log, with the row id, so any study that used it can be re-read. Readers that must skip it filter by id in code review. |
| A duplicate row                                    | Leave it. Duplicates of an opening line are already refused by the unique index; other duplicates are harmless to as-of reads.                                     |
| A row must not be held (data rights, legal demand) | Section 2.                                                                                                                                                         |
| Corruption that breaks readers                     | Section 2.                                                                                                                                                         |

## 2. Authorized mutation

Only the founder may authorize this, and only the founder runs it. No job,
workflow, script or agent may disable the trigger. An agent asked to do so
refuses and points here.

Before starting, all of these exist in writing:

1. A numbered entry in `docs/decisions/v2-open-decisions.md` stating which rows
   (by id, or by an exact filter and the row count it matches), why, and that the
   founder authorizes it.
2. The affected rows exported and kept (CSV from the SQL editor) unless the
   reason for removal is that they must not be held, in which case the export is
   the id list and the row count only.
3. A restore point: a Neon branch of production taken immediately before
   (`Branches → Create child branch`), named `line-history-correction-<date>`.

Then, in the Neon SQL editor on the production branch, as **one transaction**:

```sql
BEGIN;

-- 1. How many rows the filter matches. Stop if this is not the authorized count.
SELECT count(*) FROM event_line_history WHERE id IN (/* authorized ids */);

-- 2. Lift the refusal for this transaction's statement only.
ALTER TABLE event_line_history DISABLE TRIGGER event_line_history_immutable;

-- 3. The one authorized statement. Always by id; never without a WHERE.
DELETE FROM event_line_history WHERE id IN (/* authorized ids */);

-- 4. Put the refusal back before committing.
ALTER TABLE event_line_history ENABLE TRIGGER event_line_history_immutable;

-- 5. Must list both triggers (event_line_history_immutable and
--    event_line_history_no_truncate) with 'O' (enabled). Anything else: ROLLBACK.
SELECT tgname, tgenabled FROM pg_trigger
WHERE tgrelid = 'event_line_history'::regclass AND NOT tgisinternal;

COMMIT;
```

Rules for the transaction:

- If any step surprises you, `ROLLBACK`. A rollback also restores the trigger.
- `DISABLE TRIGGER` locks the table against writes until the transaction ends,
  so nothing else can change rows while the refusal is lifted. Keep the
  transaction short and do not run it during a game window.
- One statement at step 3. A second correction is a second decision entry.
  Between steps 2 and 4 the table accepts any UPDATE or DELETE from this
  session, not only the authorized one, so type nothing else there.
- Never drop the trigger or its function, and never use
  `session_replication_role`.
- Never `TRUNCATE` this table, and never disable
  `event_line_history_no_truncate`. Migration 0091 refuses TRUNCATE with its
  own statement-level trigger (finding MG-6, fixed), and this procedure does
  not lift it: a correction removes named rows by id, nothing else.

## 3. Afterwards

1. Run the check again outside the transaction; it must return `O`:

   ```sql
   SELECT tgname, tgenabled FROM pg_trigger
   WHERE tgrelid = 'event_line_history'::regclass AND NOT tgisinternal;
   ```

   Both `event_line_history_immutable` and `event_line_history_no_truncate`
   must be listed with `O`.

2. Confirm both refusals work. Each statement is safe on its own: if a guard
   were missing, the block raises and the change is undone. Each must print
   `refused`:

   ```sql
   DO $$ BEGIN
     DELETE FROM event_line_history WHERE id = (SELECT min(id) FROM event_line_history);
     RAISE EXCEPTION 'DELETE was allowed';
   EXCEPTION WHEN restrict_violation THEN RAISE NOTICE 'refused';
   END $$;

   DO $$ BEGIN
     TRUNCATE event_line_history;
     RAISE EXCEPTION 'TRUNCATE was allowed';
   EXCEPTION WHEN restrict_violation THEN RAISE NOTICE 'refused';
   END $$;
   ```

3. Add to the decision entry: the time, the row count removed or changed, and the
   name of the restore branch. Delete the restore branch after seven days if
   nothing depended on the rows.
4. Any experiment or report that read the affected rows is re-run or annotated.

## 4. Recovery

- **A correction went wrong, same transaction:** `ROLLBACK`.
- **A correction went wrong, already committed:** restore the affected rows
  from the restore branch by id (an INSERT, which the trigger allows). List
  every column and copy every value, including `id`, `read_at` and
  `available_at` (an explicit NULL where the original was NULL); a column left
  out takes its default, and a new `available_at` would change what as-of
  replay sees. Do not reset the production branch to the restore point; that
  would discard every write since.
- **Either trigger was left disabled:** run its `ENABLE TRIGGER` statement alone,
  then the two checks in section 3, and record it as an incident in
  `docs/ops/incident-runbook.md` terms.
- **Migration 0091 itself must be undone:** see "Recovery" in
  `docs/ops/testing/pr-576-review.md`. Reverting the code and leaving the schema
  is the preferred path.

## Evidence

The transaction in section 2 and both checks in section 3 were run against a
throwaway Postgres migrated through 0091 with synthetic rows; results are
recorded in `docs/ops/testing/pr-576-review.md`.
