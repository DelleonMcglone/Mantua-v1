-- Review F-10: each seeder commitment counts against an allocation,
-- `standard` (game markets) or `combo`, each with its own limits under the
-- global ones. Existing rows are game-market seeds. Idempotent.
ALTER TABLE "seeder_capital_commitments" ADD COLUMN IF NOT EXISTS "scope" varchar(16) DEFAULT 'standard' NOT NULL;
