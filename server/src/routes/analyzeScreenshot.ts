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