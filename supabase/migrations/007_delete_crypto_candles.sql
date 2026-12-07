-- Phase 0c: Stop storing crypto candles in Supabase.
-- Delete existing BTCUSDT/ETHUSDT rows from the candles table.
-- Keep the table for gold (XAUUSD) only.
-- Safe to re-run.

delete from public.candles
where symbol in ('BTCUSDT', 'ETHUSDT');

-- Verify remaining rows are gold only
select symbol, count(*) as candle_count
from public.candles
group by symbol
order by symbol;
