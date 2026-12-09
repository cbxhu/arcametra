import { Router, type Response } from 'express';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
} from '../config/markets.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { analyzeIctSmc, type EngineCandle, type EngineOutput } from '../engine/ictSmc.js';
import {
  getCachedEngineOutput,
  setCachedEngineOutput,
} from '../lib/engineCache.js';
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
import { deterministicExplanation, generateLlmExplanation } from '../services/explanations.js';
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

    // Strip data: URL prefix if present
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

      // Per-user cooldown (10s) on screenshot analysis to stay inside free-tier
      // rate limits. Super admins bypass.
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

      // Pre-check quota (read only). Quota is consumed only after the provider
      // call succeeds, so a failed analysis never deducts the monthly limit.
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

      // Step 1: Analyze the screenshot with the configured vision model to extract price levels.
      // If this fails, no quota is consumed (see consume step below).
      const screenshotResult = deps.analyzeScreenshot
        ? await deps.analyzeScreenshot(imageBase64, mimeType)
        : await analyzeScreenshot(imageBase64, mimeType);

      const { candles, symbol, timeframe, extractedLevels } = screenshotResult;

      // Step 2: Validate the extracted symbol/timeframe
      if (!isSupportedSymbol(symbol)) {
        res.status(400).json({
          error: 'unsupported_symbol',
          message: `Extracted symbol "${symbol}" is not supported. Supported: ${SUPPORTED_SYMBOLS.join(', ')}`,
          extractedLevels,
        });
        return;
      }

      if (!isSupportedTimeframe(timeframe)) {
        res.status(400).json({
          error: 'unsupported_timeframe',
          message: `Extracted timeframe "${timeframe}" is not supported. Supported: ${SUPPORTED_TIMEFRAMES.join(', ')}`,
          extractedLevels,
        });
        return;
      }

      // Step 3: Run ICT/SMC engine on the extracted candles
      // Use cached output if available (same extracted candles = same result).
      const cachedEngine = getCachedEngineOutput(symbol, timeframe, candles);
      const result: EngineOutput = cachedEngine
        ? cachedEngine
        : (() => {
            const r = analyzeIctSmc(symbol, timeframe, candles);
            setCachedEngineOutput(symbol, timeframe, candles, r);
            return r;
          })();
      const resultJson = result as unknown as Record<string, unknown>;

      // Step 4: Generate explanation (LLM or deterministic fallback).
      // LLM failure is covered by the deterministic fallback, so analysis
      // still counts as successful and consumes quota.
      const explanation =
        (await generateLlmExplanation(result, symbol, timeframe)) ??
        deterministicExplanation(result, symbol, timeframe);

      // Step 5: Consume quota only after the provider call succeeded.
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

      // Step 6: Save analysis record
      let analysis: SavedAnalysis;
      if (deps.saveAnalysis) {
        analysis = await deps.saveAnalysis({
          userId: user.id,
          symbol,
          timeframe,
          resultJson,
          explanation,
        });
      } else {
        const { data, error } = await supabase!
          .from('analyses')
          .insert({
            user_id: user.id,
            symbol,
            timeframe,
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

      res.status(201).json({
        analysis,
        plan: planInfo.effectivePlan,
        quota: quotaResult.quota,
        extractedLevels,
        source: 'screenshot',
        disclaimer: 'Not financial advice. Screenshot-extracted prices are approximate.',
      });
    } catch (err) {
      // Never surface raw provider JSON to the client. Log full details
      // server-side and return a short friendly message.
      const { statusCode, message } = llmFriendlyError(err);
      res.status(statusCode).json({
        error: 'analyze_screenshot_failed',
        message,
      });
    }
  });

  return router;
}
