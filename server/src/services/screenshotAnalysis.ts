import type { EngineCandle } from '../engine/ictSmc.js';
import { generateStrictJson, isVisionAvailable, resolveProvider } from '../lib/llm.js';
import { isSupportedSymbol } from '../config/markets.js';

const MAX_CANDLES_FROM_SCREENSHOT = 200;
const MAX_IMAGE_BYTES = 1_000_000; // ~1 MB server-side rejection threshold

/**
 * Result of analyzing a user-uploaded chart screenshot.
 * The extracted OHLC data is approximate — NVIDIA NIM vision reads price labels
 * and trends from the image, then we synthesize a candle series that matches
 * the visible range. It is good enough for ICT/SMC overlay demonstration,
 * but should not be treated as precise exchange data.
 */
export interface ScreenshotAnalysisResult {
  candles: EngineCandle[];
  symbol: string;
  timeframe: string;
  extractedLevels: {
    recentHigh: number | null;
    recentLow: number | null;
    currentPrice: number | null;
    trend: 'bullish' | 'bearish' | 'range';
  };
  rawLlmResponse: string;
}

export function parsePriceJson(text: string): Record<string, unknown> | null {
  try {
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function extractPricesFromText(text: string): {
  high: number | null;
  low: number | null;
  current: number | null;
} {
  // Look for price-like numbers (2-7 digits, optional decimals)
  const priceRegex = /\b\d{2,6}(?:\.\d{1,4})?\b/g;
  const matches = text.match(priceRegex);
  if (!matches) return { high: null, low: null, current: null };

  const prices = matches
    .map((m) => Number(m))
    .filter((n) => Number.isFinite(n) && n > 1 && n < 1_000_000);

  if (prices.length === 0) return { high: null, low: null, current: null };

  return {
    high: Math.max(...prices),
    low: Math.min(...prices),
    current: prices[prices.length - 1] ?? null,
  };
}

export function generateSyntheticCandles(
  extracted: { high: number | null; low: number | null; current: number | null },
  count: number,
): EngineCandle[] {
  const now = Date.now();
  const candles: EngineCandle[] = [];

  // No usable price data — generate neutral candles around a base price
  if (!extracted.high || !extracted.low || !extracted.current) {
    const basePrice = 100;
    for (let i = 0; i < count; i += 1) {
      const ts = new Date(now - (count - i) * 15 * 60 * 1000);
      const open = basePrice + (Math.random() - 0.5) * 2;
      const close = open + (Math.random() - 0.5) * 2;
      const high = Math.max(open, close) + Math.random() * 1;
      const low = Math.min(open, close) - Math.random() * 1;
      candles.push({ ts, open, high, low, close, volume: 1000 });
    }
    return candles;
  }

  // Synthesize a series that moves from the low toward the current price
  const range = extracted.high - extracted.low;
  let price = extracted.low;

  for (let i = 0; i < count; i += 1) {
    const ts = new Date(now - (count - i) * 15 * 60 * 1000);
    const open = price;
    const drift = (extracted.current - price) / Math.max(1, count - i);
    const noise = (Math.random() - 0.5) * range * 0.02;
    const close = Math.max(open + drift + noise, extracted.low * 0.995);
    const high = Math.max(open, close) + Math.random() * range * 0.03;
    const low = Math.min(open, close) - Math.random() * range * 0.03;

    candles.push({
      ts,
      open: Number(open.toFixed(4)),
      high: Number(Math.max(high, open, close).toFixed(4)),
      low: Number(Math.min(low, open, close).toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: 1000 + Math.floor(Math.random() * 500),
    });
    price = close;
  }

  return candles;
}

/**
 * Strict JSON schema for the screenshot vision response.
 */
const SCREENSHOT_VISION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['symbol', 'timeframe', 'recentHigh', 'recentLow', 'currentPrice', 'trend'],
  properties: {
    symbol: { type: 'string' },
    timeframe: { type: 'string' },
    recentHigh: { type: ['number', 'null'] },
    recentLow: { type: ['number', 'null'] },
    currentPrice: { type: ['number', 'null'] },
    trend: { type: 'string' },
  },
};

/**
 * Send a chart screenshot to the configured vision model, extract approximate price levels,
 * and synthesize a candle series that matches the visible chart range.
 * Logs: vision model used, HTTP status, time taken (no image data, no keys).
 */
export async function analyzeScreenshot(
  imageBase64: string,
  mimeType: string,
): Promise<ScreenshotAnalysisResult> {
  // If vision is not configured on the active LLM provider, return a neutral
  // fallback instead of throwing. The frontend still works — it shows the
  // uploaded image, reports that extraction is unavailable, and renders a
  // neutral chart.
  if (!isVisionAvailable()) {
    const neutralCandles = generateSyntheticCandles(
      { high: null, low: null, current: null },
      MAX_CANDLES_FROM_SCREENSHOT,
    );
    return {
      candles: neutralCandles,
      symbol: 'BTCUSDT',
      timeframe: '15m',
      extractedLevels: {
        recentHigh: null,
        recentLow: null,
        currentPrice: null,
        trend: 'range',
      },
      rawLlmResponse: 'Vision model not configured on server (set GROQ_VISION_MODEL or NVIDIA_VISION_MODEL)',
    };
  }

  // Reject oversized images server-side (saves bandwidth and tokens).
  const imageByteSize = Math.ceil((imageBase64.length * 3) / 4);
  if (imageByteSize > MAX_IMAGE_BYTES) {
    throw new Error('Image too large for analysis. Please upload a smaller screenshot (under 1 MB).');
  }

  const provider = resolveProvider();
  const visionModel = provider.visionModel || 'unknown';
  const startTime = Date.now();

  try {
    const result = await generateStrictJson({
      requireVision: true,
      timeoutMs: 15_000,
      strictJson: true,
      jsonSchema: SCREENSHOT_VISION_SCHEMA,
      contents: [{
        parts: [
          {
            text: `Analyze this financial chart screenshot. Extract:
1. The symbol/market being traded (a crypto USDT pair like BTCUSDT, ETHUSDT, or unknown)
2. The approximate timeframe (one of: 15m, 1h, 4h, 1d, or unknown)
3. The highest price visible on the chart (recentHigh)
4. The lowest price visible on the chart (recentLow)
5. The current/most recent price (currentPrice)
6. The overall trend (bullish, bearish, or range)

Respond with ONLY a raw JSON object, no markdown formatting:
{"symbol": "BTCUSDT", "timeframe": "15m", "recentHigh": 50914.00, "recentLow": 46500.00, "currentPrice": 50914.00, "trend": "bullish"}

If a value cannot be determined, use null.`,
          },
          {
            inlineData: {
              mimeType,
              data: imageBase64,
            },
          },
        ],
      }],
    });

    const latencyMs = Date.now() - startTime;
    console.log(`[screenshot] visionModel=${visionModel} provider=${provider.type} latencyMs=${latencyMs} model=${result.model}`);

    const rawLlmResponse = result.text;

    // Parse structured JSON from the LLM response
    const parsed = result.parsed as Record<string, unknown> | null;

    let symbol = 'BTCUSDT';
    if (parsed?.symbol && isSupportedSymbol(String(parsed.symbol).toUpperCase())) {
      symbol = String(parsed.symbol).toUpperCase();
    }

    let timeframe = '15m';
    if (parsed?.timeframe && ['15m', '1h', '4h', '1d'].includes(String(parsed.timeframe).toLowerCase())) {
      timeframe = String(parsed.timeframe).toLowerCase();
    }

    const textPrices = extractPricesFromText(rawLlmResponse);
    const recentHigh =
      parsed?.recentHigh != null ? Number(parsed.recentHigh) : textPrices.high;
    const recentLow =
      parsed?.recentLow != null ? Number(parsed.recentLow) : textPrices.low;
    const currentPrice =
      parsed?.currentPrice != null ? Number(parsed.currentPrice) : textPrices.current;

    // Validate extracted price levels
    const validationErrors: string[] = [];
    const MIN_PRICE = 0.01;
    const MAX_PRICE = 1_000_000;

    if (recentHigh != null) {
      if (!Number.isFinite(recentHigh)) validationErrors.push('recentHigh is not a valid number');
      else if (recentHigh < MIN_PRICE || recentHigh > MAX_PRICE) validationErrors.push(`recentHigh ${recentHigh} outside sane range [${MIN_PRICE}, ${MAX_PRICE}]`);
    }
    if (recentLow != null) {
      if (!Number.isFinite(recentLow)) validationErrors.push('recentLow is not a valid number');
      else if (recentLow < MIN_PRICE || recentLow > MAX_PRICE) validationErrors.push(`recentLow ${recentLow} outside sane range [${MIN_PRICE}, ${MAX_PRICE}]`);
    }
    if (currentPrice != null) {
      if (!Number.isFinite(currentPrice)) validationErrors.push('currentPrice is not a valid number');
      else if (currentPrice < MIN_PRICE || currentPrice > MAX_PRICE) validationErrors.push(`currentPrice ${currentPrice} outside sane range [${MIN_PRICE}, ${MAX_PRICE}]`);
    }
    if (recentHigh != null && recentLow != null && recentHigh <= recentLow) {
      validationErrors.push(`recentHigh (${recentHigh}) must be > recentLow (${recentLow})`);
    }

    if (validationErrors.length > 0) {
      throw new Error(`Invalid price levels extracted: ${validationErrors.join('; ')}`);
    }

    const candles = generateSyntheticCandles(
      {
        high: Number.isFinite(recentHigh) ? recentHigh : null,
        low: Number.isFinite(recentLow) ? recentLow : null,
        current: Number.isFinite(currentPrice) ? currentPrice : null,
      },
      MAX_CANDLES_FROM_SCREENSHOT,
    );

    let trend: 'bullish' | 'bearish' | 'range' = 'range';
    if (parsed?.trend && ['bullish', 'bearish', 'range'].includes(String(parsed.trend).toLowerCase())) {
      trend = String(parsed.trend).toLowerCase() as 'bullish' | 'bearish' | 'range';
    }

    return {
      candles,
      symbol,
      timeframe,
      extractedLevels: {
        recentHigh: Number.isFinite(recentHigh) ? recentHigh : null,
        recentLow: Number.isFinite(recentLow) ? recentLow : null,
        currentPrice: Number.isFinite(currentPrice) ? currentPrice : null,
        trend,
      },
      rawLlmResponse,
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    console.error(`[screenshot] visionModel=${visionModel} provider=${provider.type} latencyMs=${latencyMs} error=${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}
