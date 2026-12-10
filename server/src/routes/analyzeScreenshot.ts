import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { analyzeScreenshot, type ScreenshotAnalysisResult } from '../services/screenshotAnalysis.js';
import {
  buildQuotaSummary,
  consumeAnalysisQuota,
  ensureProfile,
  getCurrentMonthUtc,
  getMonthlyUsage,
  resolveEffectivePlan,
  type ConsumeQuotaResult,
  type ProfileRow,
} from '../services/plans.js';
import { checkUserCooldown, llmFriendlyError } from '../lib/llm.js';

interface VisionSwingPoint {
  price: number;
  confidence: 'low' | 'medium' | 'high';
}

interface VisionResult {
  symbol: string;
  timeframe: string | null;
  lastPrice: number | null;
  axisMin: number | null;
  axisMax: number | null;
  swingHighs: VisionSwingPoint[];
  swingLows: VisionSwingPoint[];
  trend: 'up' | 'down' | 'range';
}

interface OutlookScenario {
  label: string;
  level: string;
  distancePoints: string;
  distancePercent: string;
}

interface OutlookResult {
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  biasConfidence: 'Low' | 'Medium' | 'High';
  scenarios: [OutlookScenario, OutlookScenario] | null;
  invalidation: string | null;
  missingLevels: boolean;
}

function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '-';
  const abs = Math.abs(price);
  let decimals: number;
  if (abs >= 1000) decimals = 0;
  else if (abs >= 100) decimals = 1;
  else if (abs >= 10) decimals = 2;
  else decimals = 3;
  return price.toFixed(decimals);
}

function calcDistance(lastPrice: number, level: number): { points: string; percent: string } {
  const diff = level - lastPrice;
  const points = diff >= 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2);
  const percent = ((diff / lastPrice) * 100).toFixed(2);
  return { points, percent };
}

function buildOutlook(vision: VisionResult): OutlookResult {
  const { trend, lastPrice, swingHighs, swingLows, axisMin, axisMax } = vision;

  // Filter validated levels (confidence !== 'low' and within axis range)
  const resistances = swingHighs
    .filter(h => h.confidence !== 'low')
    .filter(h => axisMin == null || axisMax == null || (h.price >= axisMin && h.price <= axisMax))
    .map(h => h.price)
    .sort((a, b) => a - b); // ascending: nearest resistance first

  const supports = swingLows
    .filter(l => l.confidence !== 'low')
    .filter(l => axisMin == null || axisMax == null || (l.price >= axisMin && l.price <= axisMax))
    .map(l => l.price)
    .sort((a, b) => b - a); // descending: nearest support first

  const last = lastPrice ?? null;

  // Need at least 1 resistance AND 1 support for an outlook
  if (resistances.length === 0 || supports.length === 0 || last == null) {
    return {
      bias: 'Neutral',
      biasConfidence: 'Low',
      scenarios: null,
      invalidation: null,
      missingLevels: true,
    };
  }

  const nearestResistance = resistances[0];
  const nearestSupport = supports[0];

  // Next levels (or axis bounds)
  const nextResistance = resistances[1] ?? axisMax ?? nearestResistance;
  const nextSupport = supports[1] ?? axisMin ?? nearestSupport;

  // Bias from trend + last price position relative to nearest levels
  let bias: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  let biasConfidence: 'Low' | 'Medium' | 'High' = 'Low';

  const hasTrend = trend !== 'range';
  const priceAboveMid = last > (nearestSupport + nearestResistance) / 2;
  const priceBelowMid = last < (nearestSupport + nearestResistance) / 2;

  // Check if trend, price position, and swing structure agree
  const trendAgreesWithPrice = (trend === 'up' && priceAboveMid) || (trend === 'down' && priceBelowMid);
  const structureAgrees = resistances.length >= 2 && supports.length >= 2;

  if (hasTrend && trendAgreesWithPrice && structureAgrees) {
    biasConfidence = 'High';
  } else if (hasTrend || (resistances.length > 0 && supports.length > 0)) {
    biasConfidence = 'Medium';
  } else {
    biasConfidence = 'Low';
  }

  if (trend === 'up') bias = 'Bullish';
  else if (trend === 'down') bias = 'Bearish';
  else bias = 'Neutral';

  // Build scenarios
  const resDist = calcDistance(last, nearestResistance);
  const nextResDist = calcDistance(last, nextResistance);
  const supDist = calcDistance(last, nearestSupport);
  const nextSupDist = calcDistance(last, nextSupport);

  const scenarios: [OutlookScenario, OutlookScenario] = [
    {
      label: `If price closes above ${formatPrice(nearestResistance)}`,
      level: `next area is ${formatPrice(nextResistance)}`,
      distancePoints: resDist.points,
      distancePercent: resDist.percent,
    },
    {
      label: `If price closes below ${formatPrice(nearestSupport)}`,
      level: `next area is ${formatPrice(nextSupport)}`,
      distancePoints: supDist.points,
      distancePercent: supDist.percent,
    },
  ];

  // Invalidation sentence
  const midLow = Math.min(nearestSupport, nearestResistance);
  const midHigh = Math.max(nearestSupport, nearestResistance);
  const invalidation = `A close back inside ${formatPrice(midLow)}-${formatPrice(midHigh)} means the range is intact.`;

  return {
    bias,
    biasConfidence,
    scenarios,
    invalidation,
    missingLevels: false,
  };
}

export interface SavedAnalysis {
  id: string;
  symbol: string;
  timeframe: string;
  result_json: Record<string, unknown>;
  explanation: string | null;
  created_at: string;
}

export interface AnalyzeScreenshotRouteDeps {
  getProfile?: (user: { id: string; email: string }) => Promise<ProfileRow>;
  consumeQuota?: (
    userId: string,
    month: string,
    limit: number | null,
  ) => Promise<ConsumeQuotaResult>;
  saveAnalysis?: (input: {
    userId: string;
    symbol: string;
    timeframe: string;
    resultJson: Record<string, unknown>;
    explanation: string;
  }) => Promise<SavedAnalysis>;
  analyzeScreenshot?: (imageBase64: string, mimeType: string) => Promise<ScreenshotAnalysisResult>;
}

export interface ScreenshotAnalysisRequest {
  image: string; // base64-encoded image data (without data: URL prefix)
  mimeType: string;
}

export function createAnalyzeScreenshotRouter(deps: AnalyzeScreenshotRouteDeps = {}) {
  const router = Router();

  router.post('/analyze-screenshot', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const { image, mimeType } = req.body as ScreenshotAnalysisRequest;

    if (typeof image !== 'string' || image.length === 0) {
      res.status(400).json({
        error: 'invalid_image',
        message: 'Image data is required (base64-encoded)',
      });
      return;
    }

    const imageBase64 = image.replace(/^data:image\/[a-zA-Z]+;base64,/, '');

    if (!mimeType || !mimeType.startsWith('image/')) {
      res.status(400).json({
        error: 'invalid_mime_type',
        message: 'mimeType must be a valid image MIME type (e.g., image/png, image/jpeg)',
      });
      return;
    }

    try {
      const month = getCurrentMonthUtc();
      const usingCustomDeps =
        Boolean(deps.getProfile && deps.consumeQuota && deps.saveAnalysis && deps.analyzeScreenshot);
      const supabase = usingCustomDeps ? null : getSupabaseAdmin();

      if (!usingCustomDeps && !supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const profile = deps.getProfile
        ? await deps.getProfile(user)
        : await ensureProfile(supabase!, user);

      const planInfo = resolveEffectivePlan(profile);

      // Per-user cooldown (10s) on screenshot analysis
      if (!planInfo.isSuperAdmin) {
        const cooldown = checkUserCooldown(user.id, 10_000);
        if (!cooldown.ok) {
          res.status(429).json({
            error: 'screenshot_cooldown',
            message: 'Please wait a moment before analyzing another screenshot.',
            retryAfterMs: cooldown.retryAfterMs,
          });
          return;
        }
      }

      // Pre-check quota (read only). Quota consumed only after vision call succeeds.
      if (!planInfo.isSuperAdmin && !usingCustomDeps) {
        const used = await getMonthlyUsage(supabase!, user.id, month);
        if (planInfo.monthlyLimit !== null && used >= planInfo.monthlyLimit) {
          res.status(403).json({
            error: 'quota_exceeded',
            message:
              'Monthly analysis limit reached. Upgrade to Pro ($10/mo) or Max ($50/mo) for more analyses.',
            plan: planInfo.effectivePlan,
            quota: buildQuotaSummary(month, planInfo.monthlyLimit, used),
          });
          return;
        }
      }

      // Step 1: Analyze the screenshot with the vision model
      const screenshotResult = deps.analyzeScreenshot
        ? await deps.analyzeScreenshot(imageBase64, mimeType)
        : await analyzeScreenshot(imageBase64, mimeType);

      const {
        symbol,
        timeframe,
        lastPrice,
        axisMin,
        axisMax,
        swingHighs,
        swingLows,
        trend,
      } = screenshotResult;

      // Symbol and timeframe are labels only — accepted as-is from the vision model.
      // No allowlist: the screenshot page supports any symbol.
      // Preserve original timeframe (may be null) for the vision response; use default for explanation.
      const normalizedSymbol = (symbol ?? 'unknown').trim() || 'unknown';
      const normalizedTimeframe = (timeframe ?? '15m').trim() || '15m';

      // Step 2: Generate a short plain-language explanation from the validated JSON
      const explanation = buildExplanationFromVision({
        symbol: normalizedSymbol,
        timeframe: normalizedTimeframe,
        lastPrice,
        axisMin,
        axisMax,
        swingHighs,
        swingLows,
        trend,
      });

      // Step 3: Consume quota only after the vision call succeeded.
      let quotaResult: ConsumeQuotaResult;
      if (planInfo.isSuperAdmin) {
        quotaResult = { allowed: true, quota: buildQuotaSummary(month, null, 0) };
      } else if (usingCustomDeps) {
        quotaResult = await deps.consumeQuota!(user.id, month, planInfo.monthlyLimit);
      } else {
        quotaResult = await consumeAnalysisQuota(supabase!, user.id, month, planInfo.monthlyLimit);
      }

      if (!quotaResult.allowed) {
        res.status(403).json({
          error: 'quota_exceeded',
          message:
            'Monthly analysis limit reached. Upgrade to Pro ($10/mo) or Max ($50/mo) for more analyses.',
        plan: planInfo.effectivePlan,
        quota: quotaResult.quota,
        });
        return;
      }

      // Step 4: Save analysis record
      const resultJson = {
        symbol: normalizedSymbol,
        timeframe: normalizedTimeframe,
        lastPrice,
        axisMin,
        axisMax,
        swingHighs,
        swingLows,
        trend,
      };

      let analysis: SavedAnalysis;
      if (deps.saveAnalysis) {
        analysis = await deps.saveAnalysis({
          userId: user.id,
          symbol: normalizedSymbol,
          timeframe: normalizedTimeframe,
          resultJson,
          explanation,
        });
      } else {
        const { data, error } = await supabase!
          .from('analyses')
          .insert({
            user_id: user.id,
            symbol: normalizedSymbol,
            timeframe: normalizedTimeframe,
            result_json: resultJson,
            explanation,
          })
          .select('id, symbol, timeframe, result_json, explanation, created_at')
          .single<SavedAnalysis>();

        if (error || !data) {
          throw new Error(`Failed to save analysis: ${error?.message ?? 'unknown error'}`);
        }
        analysis = data;
      }

      // Build extractedLevels for backward compatibility with existing UI
      const extractedLevels = {
        recentHigh: axisMax,
        recentLow: axisMin,
        currentPrice: lastPrice,
        trend: trend === 'up' ? 'bullish' : trend === 'down' ? 'bearish' : 'range',
      };

      // Build outlook from validated vision data
      const visionForOutlook: VisionResult = {
        symbol: normalizedSymbol,
        timeframe,
        lastPrice,
        axisMin,
        axisMax,
        swingHighs,
        swingLows,
        trend,
      };
      const outlook = buildOutlook(visionForOutlook);

      res.status(201).json({
        analysis,
        plan: planInfo.effectivePlan,
        quota: quotaResult.quota,
        extractedLevels,
        source: 'screenshot',
        disclaimer: 'Not financial advice. Prices are read from your screenshot and are approximate.',
        // Add vision-specific fields for the new UI
        // Preserve original timeframe (may be null) so UI can show "Timeframe not detected"
        vision: {
          symbol: normalizedSymbol,
          timeframe,
          lastPrice,
          axisMin,
          axisMax,
          swingHighs,
          swingLows,
          trend,
        },
        outlook,
      });
    } catch (err) {
      const { statusCode, message } = llmFriendlyError(err);
      res.status(statusCode).json({
        error: 'analyze_screenshot_failed',
        message,
      });
    }
  });

  return router;
}

/**
 * Build a short plain-language explanation strictly from the vision model's validated output.
 * No engine analysis, no external data. Max 5 sentences.
 */
function buildExplanationFromVision(input: {
  symbol: string;
  timeframe: string;
  lastPrice: number | null;
  axisMin: number | null;
  axisMax: number | null;
  swingHighs: { price: number; confidence: string }[];
  swingLows: { price: number; confidence: string }[];
  trend: 'up' | 'down' | 'range';
}): string {
  const { symbol, timeframe, lastPrice, axisMin, axisMax, swingHighs, swingLows, trend } = input;

  const sentences: string[] = [];

  // Sentence 1: What we read
  const tf = timeframe || 'unknown timeframe';
  const priceStr = lastPrice != null ? formatPrice(lastPrice) : 'unknown';
  sentences.push(`${symbol} ${tf} chart shows a last price of ${priceStr}.`);

  // Sentence 2: Trend
  if (trend === 'up') {
    sentences.push('The visible candles form an uptrend with higher highs and higher lows.');
  } else if (trend === 'down') {
    sentences.push('The visible candles form a downtrend with lower highs and lower lows.');
  } else {
    sentences.push('The visible candles are moving sideways in a range.');
  }

  // Sentence 3: Axis range
  if (axisMin != null && axisMax != null) {
    sentences.push(`The visible price scale runs from ${formatPrice(axisMin)} to ${formatPrice(axisMax)}.`);
  }

  // Sentence 4: Key levels (swing highs/lows)
  const highs = swingHighs.filter(h => h.confidence !== 'low').map(h => formatPrice(h.price));
  const lows = swingLows.filter(l => l.confidence !== 'low').map(l => formatPrice(l.price));
  if (highs.length > 0 || lows.length > 0) {
    const parts: string[] = [];
    if (highs.length > 0) parts.push(`${highs.length} swing high${highs.length > 1 ? 's' : ''} at ${highs.join(', ')}`);
    if (lows.length > 0) parts.push(`${lows.length} swing low${lows.length > 1 ? 's' : ''} at ${lows.join(', ')}`);
    sentences.push(`Key levels: ${parts.join('; ')}.`);
  }

  // Sentence 5: Disclaimer reminder
  sentences.push('This is an AI read of your screenshot — prices are approximate and this is not financial advice.');

  return sentences.slice(0, 5).join(' ');
}