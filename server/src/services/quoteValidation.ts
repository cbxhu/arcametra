export interface MarketQuoteInput {
  bid: number;
  ask: number;
  mid: number;
  timestamp: string;
}

export interface AssessedMarketQuote {
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  spreadAtrRatio: number | null;
  timestamp: string;
  ageMs: number;
  status: 'normal' | 'wide' | 'stale';
}

/** Validate a live top-of-book quote and classify its execution quality. */
export function assessMarketQuote(
  quote: MarketQuoteInput,
  timeframe: string,
  atr: number,
  nowMs = Date.now(),
): AssessedMarketQuote | null {
  if (
    !Number.isFinite(quote.bid) || !Number.isFinite(quote.ask) ||
    quote.bid <= 0 || quote.ask < quote.bid ||
    !Number.isFinite(quote.mid) || quote.mid <= 0 ||
    !Number.isFinite(new Date(quote.timestamp).getTime())
  ) return null;

  const quoteTime = new Date(quote.timestamp).getTime();
  const ageMs = Math.max(0, nowMs - quoteTime);
  const spread = quote.ask - quote.bid;
  const spreadAtrRatio = Number.isFinite(atr) && atr > 0 ? spread / atr : null;
  const freshnessLimit = timeframe === '1m' ? 90_000 : 300_000;
  const status = ageMs > freshnessLimit
    ? 'stale'
    : spreadAtrRatio !== null && spreadAtrRatio > 0.15 ? 'wide' : 'normal';

  return {
    bid: quote.bid,
    ask: quote.ask,
    mid: quote.mid,
    spread: Number(spread.toFixed(8)),
    spreadAtrRatio: spreadAtrRatio === null ? null : Number(spreadAtrRatio.toFixed(4)),
    timestamp: quote.timestamp,
    ageMs,
    status,
  };
}
