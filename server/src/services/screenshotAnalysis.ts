import { env } from '../config/env.js';
import type { EngineCandle } from '../engine/ictSmc.js';

const GEMINI_VISION_TIMEOUT_MS = 15_000;
const MAX_CANDLES_FROM_SCREENSHOT = 200;

interface GeminiPart {
  text?: string;
}

interface GeminiContent {
  parts?: GeminiPart[];
}

interface GeminiCandidate {
  content?: GeminiContent;
}

/**
 * Result of analyzing a user-uploaded chart screenshot.
 * The extracted OHLC data is approximate — Gemini vision reads price labels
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
  rawGeminiResponse: string;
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
 * Send a chart screenshot to Gemini vision, extract approximate price levels,
 * and synthesize a candle series that matches the visible chart range.
 */
export async function analyzeScreenshot(
  imageBase64: string,
  mimeType: string,
): Promise<ScreenshotAnalysisResult> {
  // If Gemini Vision is not configured, return a neutral fallback instead of
  // throwing. The frontend still works — it shows the uploaded image, reports
  // that extraction is unavailable, and renders a neutral chart.
  if (!env.geminiApiKey) {
    const neutralCandles = generateSyntheticCandles(
      { high: null, low: null, current: null },
      MAX_CANDLES_FROM_SCREENSHOT,
    );
    return {
      candles: neutralCandles,
      symbol: 'XAUUSD',
      timeframe: '15m',
      extractedLevels: {
        recentHigh: null,
        recentLow: null,
        currentPrice: null,
        trend: 'range',
      },
      rawGeminiResponse: 'Gemini Vision not configured on server',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_VISION_TIMEOUT_MS);

  try {
    const model = encodeURIComponent(env.geminiModel);
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              {
                text: `Analyze this financial chart screenshot. Extract:
1. The symbol/market being traded (one of: XAUUSD, BTCUSDT, ETHUSDT, or unknown)
2. The approximate timeframe (one of: 15m, 1h, 4h, 1d, or unknown)
3. The highest price visible on the chart (recentHigh)
4. The lowest price visible on the chart (recentLow)
5. The current/most recent price (currentPrice)
6. The overall trend (bullish, bearish, or range)

Respond with ONLY a raw JSON object, no markdown formatting:
{"symbol": "XAUUSD", "timeframe": "15m", "recentHigh": 2650.50, "recentLow": 2600.25, "currentPrice": 2640.00, "trend": "bullish"}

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
          generationConfig: { temperature: 0.1, maxOutputTokens: 400 },
        }),
      },
    );

    if (!response.ok) {
      let detail = '';
      try {
        const body = await response.text();
        detail = body.slice(0, 500);
      } catch {
        // ignore
      }
      throw new Error(
        `Gemini vision API error (${response.status}): ${detail || response.statusText}`,
      );
    }

    const payload = await response.json() as {
      candidates?: Array<GeminiCandidate>;
    };

    const text =
      payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim() ?? '';
    const rawGeminiResponse = text;

    // Try to parse structured JSON from Gemini
    const parsed = parsePriceJson(rawGeminiResponse);

    let symbol = 'XAUUSD';
    if (parsed?.symbol && ['XAUUSD', 'BTCUSDT', 'ETHUSDT'].includes(String(parsed.symbol).toUpperCase())) {
      symbol = String(parsed.symbol).toUpperCase();
    }

    let timeframe = '15m';
    if (parsed?.timeframe && ['15m', '1h', '4h', '1d'].includes(String(parsed.timeframe).toLowerCase())) {
      timeframe = String(parsed.timeframe).toLowerCase();
    }

    const textPrices = extractPricesFromText(rawGeminiResponse);
    const recentHigh =
      parsed?.recentHigh != null ? Number(parsed.recentHigh) : textPrices.high;
    const recentLow =
      parsed?.recentLow != null ? Number(parsed.recentLow) : textPrices.low;
    const currentPrice =
      parsed?.currentPrice != null ? Number(parsed.currentPrice) : textPrices.current;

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
      rawGeminiResponse,
    };
  } catch (err) {
    throw new Error(
      `Screenshot analysis failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  } finally {
    clearTimeout(timer);
  }
}
