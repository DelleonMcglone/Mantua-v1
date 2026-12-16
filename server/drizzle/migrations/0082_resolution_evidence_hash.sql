-- Track D3: the sha256 of each resolution's evidence bundle (source_payload,
-- canonical JSON with sorted keys), written with the row
-- (lib/sports/evidence-hash.ts). Rows written before this migration keep a
-- null hash. Idempotent per the 0009 convention.
ALTER TABLE "resolutions" ADD COLUMN IF NOT EXISTS "evidence_hash" varchar(64);
