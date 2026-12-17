-- Review F-4: a dispute window belongs to the outcome it was opened for
-- ("winner:<0|1|2>" or "void"), not just the event. A pass that would settle
-- a different outcome restarts the window. Additive and nullable; a row
-- without it is treated as a mismatch (restart), so old windows err toward
-- delay. Idempotent per the 0009 convention.
ALTER TABLE "resolution_reviews" ADD COLUMN IF NOT EXISTS "dispute_window_outcome" varchar(16);
