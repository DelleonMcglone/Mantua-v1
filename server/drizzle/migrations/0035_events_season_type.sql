-- Task 084: the feed's season type on each event, so preseason finals stay
-- out of the estimator's record, form, margin and head-to-head inputs.
-- Idempotent per the 0009 convention.
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "season_type" varchar(16);
