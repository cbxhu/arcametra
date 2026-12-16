/**
 * Engine Types - Shared between server and web
 * Mirrors the server engine output types for type safety
 */

// Engine Candle
export interface EngineCandle {
  ts: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

// Engine Level (Support/Resistance)
export interface EngineLevel {
  price: number;
  type: 'swing_high' | 'swing_low' | 'support' | 'resistance' | 'equal_high' | 'equal_low' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'session_high' | 'session_low';
  timeframe: string;
  timestamp: string;
  strength?: number;
  touches?: number;
}

// Engine Zone (FVG, OB)
export interface EngineZone {
  type: 'fvg' | 'ob' | 'equilibrium';
  top: number;
  bottom: number;
  timeframe: string;
  timestamp: string;
  direction?: 'bullish' | 'bearish';
  mitigated?: boolean;
}

// Liquidity Pool
export interface LiquidityPool {
  price: number;
  type: 'buy_side' | 'sell_side';
  source: 'swing_high' | 'swing_low' | 'equal_highs' | 'equal_lows' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'session_high' | 'session_low';
  side: 'buy' | 'sell';
  status: 'untouched' | 'swept' | 'taken';
  timeframe: string;
  timestamp: string;
  touches?: number;
  strength?: number;
}

// Engine Marker (for chart markers)
export interface EngineMarker {
  price: number;
  time: string;
  label: string;
  direction: 'up' | 'down';
  type: 'entry' | 'stop' | 'target' | 'swing' | 'structure' | 'liquidity';
  color?: string;
}

// Engine Setup (Trade setup)
export interface EngineSetup {
  direction: 'long' | 'short';
  entry: number;
  stop: number;
  targets: number[];
  rr: number;
  confidence: number;
  postNews: boolean;
}

// Engine News
export interface EngineNews {
  state: 'none' | 'upcoming' | 'active' | 'settling' | 'cleared' | 'unknown';
  eventTitle: string | null;
  eventTimeUtc: string | null;
  minutesUntil: number | null;
  blocked: boolean;
}

// Engine Output (Full analysis result)
export interface EngineOutput {
  symbol: string;
  timeframe: string;
  trend: 'bullish' | 'bearish' | 'range';
  levels: EngineLevel[];
  zones: EngineZone[];
  liquidity: LiquidityPool[];
  structure: Array<{
    type: 'BOS' | 'CHoCH' | 'MSS';
    price: number;
    time: string;
    direction: 'bullish' | 'bearish';
  }>;
  setups: EngineSetup[];
  news: EngineNews;
}

// Multi-timeframe result
export interface MultiTfResult {
  symbol: string;
  timeframes: Map<string, EngineOutput>;
  markers: Map<string, EngineMarker[]>;
  meta: {
    lastCandleTime: Map<string, string>;
    cpuTimeMs: number;
    lookbackUsed: number;
  };
  liquidity: {
    liquidityPools: LiquidityPool[];
    contexts: Map<string, any>;
    setupFlow: any;
  };
}

// Market Overview Response (from API)
export interface MarketOverviewResponse {
  market: string;
  direction: 'buy' | 'sell' | null;
  entry: number | null;
  stop: number | null;
  targets: number[];
  rr: number | null;
  confidence: 'low' | 'medium' | 'high' | null;
  bias: 'bullish' | 'bearish' | 'range';
  explanation: string;
  updatedAt: string;
  dataStatus: 'ok' | 'stale' | 'market_closed' | 'unavailable';
  candleAgeMinutes: number | null;
  unavailableReason?: string;
  news?: EngineNews;
}

// Candles API Response
export interface CandleRow {
  symbol: string;
  timeframe: string;
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandlesResponse {
  symbol: string;
  timeframe: string;
  candles: CandleRow[];
  cached: boolean;
  delayed?: boolean;
  lastCandleTime: string | null;
  fetchedAt: string;
}

// News Event (for calendar)
export interface NewsEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'low' | 'medium' | 'high' | 'holiday';
  timestamp: string;
  actual?: number | null;
  forecast?: number | null;
  previous?: number | null;
}

// User Profile
export interface UserProfile {
  id: string;
  email: string;
  subscription_tier: 'free' | 'pro' | 'max';
  analyses_used_today: number;
  analyses_used_this_month: number;
  chat_messages_used_today: number;
  last_analysis_reset: string;
  last_chat_reset: string;
  last_monthly_reset: string;
  created_at: string;
  updated_at: string;
}

// Subscription
export interface Subscription {
  id: string;
  user_id: string;
  razorpay_subscription_id: string;
  razorpay_plan_id: string;
  tier: 'pro' | 'max';
  status: 'created' | 'authenticated' | 'active' | 'cancelled' | 'expired' | 'halted' | 'paused';
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  created_at: string;
  updated_at: string;
}

// Invoice
export interface Invoice {
  id: string;
  user_id: string;
  razorpay_invoice_id: string;
  razorpay_payment_id: string | null;
  subscription_id: string | null;
  amount: number;
  currency: string;
  status: 'paid' | 'failed' | 'pending';
  invoice_url: string | null;
  period_start: string | null;
  period_end: string | null;
  created_at: string;
}