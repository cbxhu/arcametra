import { generateStrictJson, isVisionAvailable, resolveProvider } from '../lib/llm.js';

const MAX_IMAGE_BYTES = 1_000_000; // ~1 MB server-side rejection threshold

/**
 * Result of analyzing a user-uploaded chart screenshot.
 * Returns only what is directly readable from the image — no engine analysis.
 */
export interface ScreenshotAnalysisResult {
  symbol: string;
  timeframe: string | null;
  lastPrice: number | null;
  axisMin: number | null;
  axisMax: number | null;
  swingHighs: { price: number; confidence: 'low' | 'medium' | 'high' }[];
  swingLows: { price: number; confidence: 'low' | 'medium' | 'high' }[];
  trend: 'up' | 'down' | 'range';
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

/**
 * Strict JSON schema for the screenshot vision response.
 * Only what can be directly read from the chart image.
 */
const SCREENSHOT_VISION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: [
    'symbol',
    'timeframe',
    'lastPrice',
    'axisMin',
    'axisMax',
    'swingHighs',
    'swingLows',
    'trend',
  ],
  properties: {
    symbol: { type: 'string' },
    timeframe: { type: ['string', 'null'] },
    lastPrice: { type: ['number', 'null'] },
    axisMin: { type: ['number', 'null'] },
    axisMax: { type: ['number', 'null'] },
    swingHighs: {
      type: 'array',
      items: {
        type: 'object',
        required: ['price', 'confidence'],
        properties: {
          price: { type: 'number' },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
      },
    },
    swingLows: {
      type: 'array',
      items: {
        type: 'object',
        required: ['price', 'confidence'],
        properties: {
          price: { type: 'number' },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
      },
    },
    trend: { type: 'string', enum: ['up', 'down', 'range'] },
  },
};

/**
 * Send a chart screenshot to the configured vision model, extract only directly readable data.
 * No synthetic candles, no engine analysis.
 * Logs: vision model used, HTTP status, time taken (no image data, no keys).
 */
export async function analyzeScreenshot(
  imageBase64: string,
  mimeType: string,
): Promise<ScreenshotAnalysisResult> {
  if (!isVisionAvailable()) {
    return {
      symbol: 'unknown',
      timeframe: null,
      lastPrice: null,
      axisMin: null,
      axisMax: null,
      swingHighs: [],
      swingLows: [],
      trend: 'range',
      rawLlmResponse: 'Vision model not configured on server (set GROQ_VISION_MODEL or NVIDIA_VISION_MODEL)',
    };
  }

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
            text: `Analyze this financial chart screenshot. Extract ONLY what is directly visible and readable:

1. Symbol/market (e.g., BTCUSDT, ETHUSDT, XAUUSD, AAPL, SPX, or "unknown")
2. Timeframe from the chart toolbar or title text. Examples: "1m", "5m", "15m", "1h", "4h", "1D", "1W", or a title like "GOLD · 1" (meaning 1 minute). Return null if not clearly visible. NEVER default to 15m.
3. Last/current price (the rightmost candle close, or null)
4. Visible Y-axis minimum price (axisMin, or null)
5. Visible Y-axis maximum price (axisMax, or null)
6. Up to 3 swing highs visible on the chart, each with:
   - price (read from axis)
   - confidence: "high" (clear label), "medium" (inferred), or "low" (estimated)
7. Up to 3 swing lows visible on the chart, each with:
   - price (read from axis)
   - confidence: "high" / "medium" / "low"
8. Overall trend over visible candles: "up" (higher highs/lows), "down" (lower highs/lows), or "range" (sideways)

Rules:
- Every price MUST be readable from the Y-axis scale. Do not guess.
- If a value cannot be read, use null.
- Swing highs/lows: max 3 each. Drop any you cannot clearly identify.
- Confidence: "high" = price label directly visible next to the swing point; "medium" = inferred from grid; "low" = rough estimate.
- Trend: judge from the visible candle sequence only.

Respond with ONLY a raw JSON object, no markdown:
{
  "symbol": "BTCUSDT",
  "timeframe": "15m",
  "lastPrice": 67450.25,
  "axisMin": 67000,
  "axisMax": 68000,
  "swingHighs": [{"price": 67800, "confidence": "high"}, {"price": 67650, "confidence": "medium"}],
  "swingLows": [{"price": 67200, "confidence": "high"}, {"price": 67350, "confidence": "medium"}],
  "trend": "up"
}`,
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
    const parsed = result.parsed as Record<string, unknown> | null;

    // Extract and validate symbol
    let symbol = 'unknown';
    if (parsed?.symbol && typeof parsed.symbol === 'string' && parsed.symbol.trim().length > 0) {
      symbol = String(parsed.symbol).trim().toUpperCase();
    }

    // Extract and validate timeframe (nullable)
    let timeframe: string | null = null;
    const validTimeframes = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];
    if (parsed?.timeframe && typeof parsed.timeframe === 'string') {
      const tf = String(parsed.timeframe).trim().toLowerCase();
      if (validTimeframes.includes(tf)) {
        timeframe = tf;
      }
    }

    // Extract and validate lastPrice
    let lastPrice: number | null = null;
    if (parsed?.lastPrice != null && Number.isFinite(parsed.lastPrice)) {
      lastPrice = Number(parsed.lastPrice);
    }

    // Extract and validate axisMin/axisMax
    let axisMin: number | null = null;
    let axisMax: number | null = null;
    if (parsed?.axisMin != null && Number.isFinite(parsed.axisMin)) {
      axisMin = Number(parsed.axisMin);
    }
    if (parsed?.axisMax != null && Number.isFinite(parsed.axisMax)) {
      axisMax = Number(parsed.axisMax);
    }

    // Validate axis range
    if (axisMin != null && axisMax != null && axisMin >= axisMax) {
      axisMin = null;
      axisMax = null;
    }

    // Extract and validate swing highs
    const swingHighs: { price: number; confidence: 'low' | 'medium' | 'high' }[] = [];
    if (Array.isArray(parsed?.swingHighs)) {
      for (const item of parsed.swingHighs) {
        if (!item || typeof item !== 'object') continue;
        const price = Number(item.price);
        const conf = String(item.confidence).toLowerCase();
        if (!Number.isFinite(price) || !['low', 'medium', 'high'].includes(conf)) continue;
        // Validate against axis range
        if (axisMin != null && axisMax != null && (price < axisMin || price > axisMax)) continue;
        swingHighs.push({ price, confidence: conf as 'low' | 'medium' | 'high' });
        if (swingHighs.length >= 3) break;
      }
    }

    // Extract and validate swing lows
    const swingLows: { price: number; confidence: 'low' | 'medium' | 'high' }[] = [];
    if (Array.isArray(parsed?.swingLows)) {
      for (const item of parsed.swingLows) {
        if (!item || typeof item !== 'object') continue;
        const price = Number(item.price);
        const conf = String(item.confidence).toLowerCase();
        if (!Number.isFinite(price) || !['low', 'medium', 'high'].includes(conf)) continue;
        // Validate against axis range
        if (axisMin != null && axisMax != null && (price < axisMin || price > axisMax)) continue;
        swingLows.push({ price, confidence: conf as 'low' | 'medium' | 'high' });
        if (swingLows.length >= 3) break;
      }
    }

    // Extract and validate trend
    let trend: 'up' | 'down' | 'range' = 'range';
    if (parsed?.trend && ['up', 'down', 'range'].includes(String(parsed.trend).toLowerCase())) {
      trend = String(parsed.trend).toLowerCase() as 'up' | 'down' | 'range';
    }

    return {
      symbol,
      timeframe,
      lastPrice,
      axisMin,
      axisMax,
      swingHighs,
      swingLows,
      trend,
      rawLlmResponse,
    };
  } catch (err) {
    const latencyMs = Date.now() - startTime;
    console.error(`[screenshot] visionModel=${visionModel} provider=${provider.type} latencyMs=${latencyMs} error=${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}