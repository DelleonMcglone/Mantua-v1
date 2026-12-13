-- Paper trading: where a simulated fill's price came from (owner's spec
-- 2026-12-13, D-182). A paper trade with no Mantua market is priced from a
-- matched Polymarket or Kalshi market, else from the sportsbook line; each
-- fill records the source, the outside market's id, when its price was
-- read, how it was matched, the slippage and the pricing method. A position
-- keeps the source that opened it. Idempotent per the 0009 convention.
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "market_source" varchar(12);
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "external_market_id" varchar(80);
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "price_timestamp" timestamp with time zone;
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "market_match_confidence" varchar(24);
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "estimated_slippage_bps" integer;
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "execution_mode" varchar(8) DEFAULT 'paper' NOT NULL;
ALTER TABLE "paper_fills" ADD COLUMN IF NOT EXISTS "pricing_method" varchar(12);
ALTER TABLE "paper_positions" ADD COLUMN IF NOT EXISTS "reference_source" varchar(12);
ALTER TABLE "paper_positions" ADD COLUMN IF NOT EXISTS "external_market_id" varchar(80);
-- Rows from before this migration: a pool fill was Mantua's quoter, a
-- reference fill was the sportsbook line.
UPDATE "paper_fills"
   SET "market_source" = CASE WHEN "fill_source" = 'pool' THEN 'mantua' ELSE 'sportsbook' END,
       "pricing_method" = CASE WHEN "fill_source" = 'pool' THEN 'pool_quote' ELSE 'indicative' END
 WHERE "market_source" IS NULL;
