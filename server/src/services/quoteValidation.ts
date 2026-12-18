export interface MarketQuoteInput {
  bid: number; ask: number; mid: number; timestamp: string;
  last?: number | null; volume?: number | null; stale?: boolean;
  quoteAgeSeconds?: number; marketState?: string;
}
export interface AssessedMarketQuote {
  bid: number; ask: number; mid: number; spread: number;
  spreadAtrRatio: number | null; timestamp: string; ageMs: number;
  last: number | null; volume: number | null; marketState: string | null;
  status: 'normal' | 'wide' | 'stale' | 'closed';
}
/** Validate a live top-of-book quote and classify its freshness/execution quality. */
export function assessMarketQuote(quote: MarketQuoteInput, timeframe: string, atr: number, nowMs = Date.now()): AssessedMarketQuote | null {
  if (
    !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) ||
    quote.bid <= 0 || quote.ask < quote.bid ||
    !Number.isFinite(quote.mid) || quote.mid <= 0 ||
    !Number.isFinite(new Date(quote.timestamp).getTime()) ||
    (quote.quoteAgeSeconds !== undefined && (!Number.isFinite(quote.quoteAgeSeconds) || quote.quoteAgeSeconds < 0))
  ) return null;
  const quoteTime = new Date(quote.timestamp).getTime();
  const ageMs = Math.max(0, nowMs - quoteTime);
  const spread = quote.ask - quote.bid;
  const spreadAtrRatio = Number.isFinite(atr) && atr > 0 ? spread / atr : null;
  const freshnessLimit = timeframe === '1m' ? 90_000 : 300_000;
  const providerAgeMs = quote.quoteAgeSeconds === undefined ? null : quote.quoteAgeSeconds * 1_000;
  const isStale = quote.stale === true || ageMs > freshnessLimit || (providerAgeMs !== null && providerAgeMs > freshnessLimit);
  const marketState = quote.marketState?.trim().toLowerCase() || null;
  // A closed session naturally stops producing fresh quotes. Preserve the
  // provider's explicit market state instead of mislabelling that expected
  // quiet period as a stale feed.
  const status = marketState === 'closed' ? 'closed' : isStale ? 'stale' : spreadAtrRatio !== null && spreadAtrRatio > 0.15 ? 'wide' : 'normal';
  return {
    bid: quote.bid, ask: quote.ask, mid: quote.mid,
    spread: Number(spread.toFixed(8)),
    spreadAtrRatio: spreadAtrRatio === null ? null : Number(spreadAtrRatio.toFixed(4)),
    timestamp: quote.timestamp, ageMs,
    last: Number.isFinite(quote.last) && (quote.last ?? 0) > 0 ? quote.last! : null,
    volume: Number.isFinite(quote.volume) && (quote.volume ?? 0) > 0 ? quote.volume! : null,
    marketState, status,
  };
}
